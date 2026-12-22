import { useI18n } from '../../i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileImage, FileText, Folder, Layers, Tag, Trash2, Upload, X } from 'lucide-react'
import type { CollectionDTO, ListCollectionsResponse } from '../../api/types.gen'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { capsuleAuthHeaders } from './capsuleCaptureApi'

interface StagedFile {
  id: string
  file: File
  previewUrl: string | null
}

export interface CapsuleDropShelfProps {
  onIngested: (count: number) => void
  onStatus: (msg: string) => void
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

export function CapsuleDropShelf({ onIngested, onStatus }: CapsuleDropShelfProps) {
  const zh = useI18n().locale === 'zh-CN'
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

    setStaged(failed)
    setIngesting(false)
    setProgress(null)
    if (okCount > 0) {
      onIngested(okCount)
      onStatus(
        failed.length > 0
          ? `Saved ${okCount}/${batch.length} assets`
          : `Saved ${okCount} ${okCount === 1 ? 'asset' : 'assets'}`,
      )
    } else {
      onStatus('Batch ingest failed')
    }
  }

  return (
    <div data-testid="capsule-drop-shelf" className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
      <div
        data-testid="capsule-drop-zone"
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDragOver(true)
        }}
        onDragLeave={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDragOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDragOver(false)
          if (e.dataTransfer?.files?.length) {
            addFiles(e.dataTransfer.files)
          }
        }}
        className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-[10px] border transition-colors motion-reduce:transition-none ${
          dragOver
            ? 'border-[var(--signal)] bg-[var(--signal-bg)] ring-2 ring-[var(--signal-border)]'
            : 'border-[var(--line-control)] bg-[var(--bg-canvas)]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          aria-label="Choose files to stage in Drop Shelf"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files)
            e.target.value = ''
          }}
        />

        {staged.length === 0 ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-1.5 px-4 text-center text-[var(--ink-2)] hover:text-[var(--ink)]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-well)] text-[var(--ink-2)]">
              <Layers className="h-4 w-4" />
            </span>
            <span className="text-xs font-medium text-[var(--ink)]">
              {zh ? '拖入文件或点按选择' : 'Drop files from Finder or Browser'}
            </span>
            <span className="text-[11px] text-[var(--ink-3)]">
              {zh ? '固定悬浮窗后可分次拖入，一起保存' : 'Pin Capsule to collect multiple assets, then batch save'}
            </span>
          </button>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-[var(--ink-2)]">
              <span className="font-medium tabular-nums">
                {staged.length} {zh ? '个文件' : staged.length === 1 ? 'item staged' : 'items staged'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="cursor-pointer text-[11px] text-[var(--signal)] hover:underline"
                >
                  {zh ? '继续添加' : 'Add more'}
                </button>
                <button
                  type="button"
                  aria-label="Clear staged files"
                  onClick={clearAll}
                  className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] text-[var(--ink-3)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-3 w-3" />
                  {zh ? '清空' : 'Clear'}
                </button>
              </div>
            </div>
            <ul className="flex-1 space-y-1 overflow-y-auto px-2 pb-2">
              {staged.map((item) => (
                <li
                  key={item.id}
                  data-testid="capsule-staged-item"
                  className="flex items-center gap-2 rounded-[8px] bg-[var(--bg-surface)] px-2 py-1.5"
                >
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="h-7 w-7 shrink-0 rounded-[5px] object-cover"
                    />
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] bg-[var(--bg-well)] text-[var(--ink-3)]">
                      {item.file.type.startsWith('image/') ? (
                        <FileImage className="h-3.5 w-3.5" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-medium text-[var(--ink)]">
                      {item.file.name}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                      {formatBytes(item.file.size)}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    onClick={() => removeStaged(item.id)}
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <FolderPicker
          folders={folders}
          value={collectionId}
          onChange={setCollectionId}
        />

        <label className="relative flex items-center">
          <Tag className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--ink-3)]" />
          <input
            aria-label="Batch tags"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder={zh ? '标签，如 ui, color' : 'Tags: ui, color'}
            className="h-7 w-full weft-field rounded-[var(--radius-control-sm)] pl-7 pr-2 text-[11px] placeholder:text-[var(--ink-3)]"
          />
        </label>
      </div>

      <button
        type="button"
        data-testid="capsule-batch-ingest-btn"
        disabled={staged.length === 0 || ingesting}
        onClick={() => void handleBatchIngest()}
        className="at-press at-ink inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-92 disabled:pointer-events-none disabled:opacity-40"
      >
        <Upload className="h-3.5 w-3.5" />
        <span>
          {progress
            ? `${zh ? '保存中' : 'Saving'} ${progress.done}/${progress.total}…`
            : `${zh ? '保存至素材库' : 'Save to Vault'}${staged.length > 0 ? ` (${staged.length})` : ''}`}
        </span>
      </button>
    </div>
  )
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
  const zh = useI18n().locale === 'zh-CN'
  const options = useMemo<CustomSelectOption[]>(
    () => [
      { value: '', label: zh ? '收集箱' : 'Unfiled (Spark)' },
      ...folders.map((folder) => ({ value: folder.id, label: folder.name })),
    ],
    [folders, zh],
  )
  return (
    <CustomSelect
      value={value}
      options={options}
      onChange={onChange}
      variant="compact"
      size="sm"
      placement="top"
      leadingIcon={<Folder className="h-3.5 w-3.5" />}
      ariaLabel="Target folder"
      dataTestId="capsule-folder-select"
      className="h-7 w-full"
    />
  )
}
