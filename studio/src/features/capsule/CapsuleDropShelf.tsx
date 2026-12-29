import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileImage, FileText, Folder, X } from 'lucide-react'
import type { CollectionDTO, ListCollectionsResponse } from '../../api/types.gen'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { capsuleAuthHeaders } from './capsuleCaptureApi'
import { formatSize, useCapsuleWords } from './capsuleWords'

interface StagedFile {
  id: string
  file: File
  previewUrl: string | null
}

export interface CapsuleDropShelfProps {
  /** Another view is on: the pane is out of sight but keeps what waits in it. */
  away: boolean
  /** Whether something waits here. */
  onHold: (holding: boolean) => void
  /** A pinned window stays open while files are fetched one at a time. */
  pinned: boolean
  onIngested: (count: number) => void
  onStatus: (msg: string) => void
}

export function CapsuleDropShelf({ away, onHold, pinned, onIngested, onStatus }: CapsuleDropShelfProps) {
  const words = useCapsuleWords()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [staged, setStaged] = useState<StagedFile[]>([])
  const [dragOver, setDragOver] = useState(false)
  const [folders, setFolders] = useState<CollectionDTO[]>([])
  const [collectionId, setCollectionId] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [ingesting, setIngesting] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const stagedRef = useRef<StagedFile[]>([])

  useEffect(() => {
    stagedRef.current = staged
  }, [staged])

  const holding = staged.length > 0
  useEffect(() => {
    onHold(holding)
  }, [holding, onHold])

  useEffect(() => {
    return () => {
      for (const item of stagedRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      }
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/v1/vault/collections', {
      credentials: 'same-origin',
      headers: capsuleAuthHeaders({ Accept: 'application/json' }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<ListCollectionsResponse>) : { items: [] }))
      .then((data) => {
        const manual = (data.items ?? []).filter((c) => c.kind !== 'smart')
        setFolders(manual)
      })
      .catch(() => {
        // Ignore offline/abort errors; folder selection remains optional.
      })
    return () => controller.abort()
  }, [])

  const addFiles = useCallback((files: FileList | File[]) => {
    const list = Array.from(files)
    if (list.length === 0) return
    const next: StagedFile[] = list.map((file, idx) => ({
      id: `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${idx}`,
      file,
      previewUrl: file.type.startsWith('image/') && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : null,
    }))
    setStaged((prev) => [...prev, ...next])
  }, [])

  const removeStaged = (id: string) => {
    setStaged((prev) => {
      const target = prev.find((item) => item.id === id)
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((item) => item.id !== id)
    })
  }

  const clearAll = () => {
    setStaged((prev) => {
      for (const item of prev) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      }
      return []
    })
  }

  const handleBatchIngest = async () => {
    if (staged.length === 0 || ingesting) return
    setIngesting(true)
    const batch = [...staged]
    const cleanTags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .join(',')

    let okCount = 0
    const failed: StagedFile[] = []
    setProgress({ done: 0, total: batch.length })

    for (let i = 0; i < batch.length; i += 1) {
      const item = batch[i]
      const form = new FormData()
      form.append('file', item.file, item.file.name || 'asset.bin')
      form.append('stage', 'spark')
      form.append('source_label', 'drop_shelf')
      if (collectionId) form.append('collection_id', collectionId)
      if (cleanTags) form.append('tags', cleanTags)

      try {
        const res = await fetch('/api/v1/vault/assets:ingest', {
          method: 'POST',
          credentials: 'same-origin',
          headers: capsuleAuthHeaders(),
          body: form,
        })
        if (res.ok) {
          okCount += 1
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
        } else {
          failed.push(item)
        }
      } catch {
        failed.push(item)
      }
      setProgress({ done: i + 1, total: batch.length })
    }

    // Only what was taken in leaves the list: what failed stays, and so does what was dropped meanwhile.
    const taken = new Set(batch.filter((item) => !failed.includes(item)).map((item) => item.id))
    setStaged((now) => now.filter((item) => !taken.has(item.id)))
    setIngesting(false)
    setProgress(null)
    if (okCount > 0) {
      onIngested(okCount)
      onStatus(words.added(okCount, batch.length))
    } else {
      onStatus(words.addedNone)
    }
  }

  return (
    <div data-testid="capsule-drop-shelf" className="weft-capsule-pane" hidden={away}>
      {/* The whole of the pane takes files, not a box in it. */}
      <div
        data-testid="capsule-drop-zone"
        data-over={dragOver || undefined}
        className="weft-capsule-zone"
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDragOver(true)
        }}
        onDragLeave={(e) => {
          e.preventDefault()
          e.stopPropagation()
          // Passing from one line to the next is not leaving.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDragOver(false)
          if (e.dataTransfer?.files?.length) {
            addFiles(e.dataTransfer.files)
          }
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          aria-label={words.chooseFiles}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files)
            e.target.value = ''
          }}
        />

        {staged.length === 0 ? (
          <div className="weft-capsule-empty">
            <p>{words.dropHere(pinned)}</p>
            <button type="button" className="weft-capsule-say" onClick={() => fileInputRef.current?.click()}>
              {words.chooseFiles}
            </button>
          </div>
        ) : (
          <>
            <div className="weft-capsule-count">
              <span>{words.fileCount(staged.length)}</span>
              <button type="button" className="weft-capsule-say" onClick={() => fileInputRef.current?.click()}>{words.addMore}</button>
              <button type="button" className="weft-capsule-say" disabled={ingesting} onClick={clearAll}>{words.clearAll}</button>
            </div>
            <ul className="weft-capsule-files">
              {staged.map((item) => (
                <li key={item.id} data-testid="capsule-staged-item" className="weft-capsule-file">
                  <span className="weft-capsule-face"><StagedFace item={item} /></span>
                  <span className="weft-capsule-words">
                    <span className="weft-capsule-name">{item.file.name}</span>
                    <span className="weft-capsule-from">{formatSize(item.file.size)}</span>
                  </span>
                  <button type="button" className="weft-icon-btn" data-size="sm" title={words.takeOut} aria-label={words.takeOutNamed(item.file.name)} disabled={ingesting} onClick={() => removeStaged(item.id)}>
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>

            <div className="weft-capsule-save">
              <div className="weft-capsule-where">
                <FolderPicker folders={folders} value={collectionId} onChange={setCollectionId} />
                <input
                  aria-label={words.tags}
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder={words.tagsHint}
                  className="weft-bare-input"
                />
              </div>
              <button type="button" data-testid="capsule-batch-ingest-btn" disabled={ingesting} onClick={() => void handleBatchIngest()} className="at-press at-ink">
                {progress ? words.adding(progress.done, progress.total) : words.addAll(staged.length)}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** A picture that cannot be drawn (a format this window does not read) is a sign like any other file. */
function StagedFace({ item }: { item: StagedFile }) {
  const [broken, setBroken] = useState(false)
  if (item.previewUrl && !broken) return <img src={item.previewUrl} alt="" onError={() => setBroken(true)} />
  return item.file.type.startsWith('image/') ? <FileImage size={15} aria-hidden /> : <FileText size={15} aria-hidden />
}

function FolderPicker({
  folders,
  value,
  onChange,
}: {
  folders: CollectionDTO[]
  value: string
  onChange: (next: string) => void
}) {
  const words = useCapsuleWords()
  const options = useMemo<CustomSelectOption[]>(
    () => [
      { value: '', label: words.inbox },
      ...folders.map((folder) => ({ value: folder.id, label: folder.name })),
    ],
    [folders, words],
  )
  return (
    <CustomSelect
      value={value}
      options={options}
      onChange={onChange}
      variant="bare"
      placement="top"
      leadingIcon={<Folder size={14} aria-hidden />}
      ariaLabel={words.folder}
      dataTestId="capsule-folder-select"
      className="weft-capsule-folder"
      menuClassName="weft-capsule-menu"
    />
  )
}
