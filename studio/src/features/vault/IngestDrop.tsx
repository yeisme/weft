import { useCallback, useEffect, useRef, useState } from 'react'
import { ClipboardPaste, FolderUp, Loader2, Upload } from 'lucide-react'
import { ingestAsset } from '../../api/endpoints/vault'
import type { AssetDTO, AssetSlot } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { useUIStore } from '../../state/ui'

interface IngestDropProps {
  defaultSlot?: AssetSlot | string
  readOnly?: boolean
  onIngested: (asset?: AssetDTO) => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function IngestDrop({ defaultSlot, readOnly = false, onIngested }: IngestDropProps) {
  const pushToast = useUIStore((s) => s.pushToast)
  const upsertJob = useUIStore((s) => s.upsertJob)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)

  const uploadBrowserFiles = useCallback(
    async (files: File[], sourceLabel: 'upload' | 'clipboard' = 'upload') => {
      if (readOnly || files.length === 0) return
      setBusy(true)
      let lastAsset: AssetDTO | undefined
      let dedupeCount = 0
      try {
        for (const file of files) {
          const title = file.name
            ? file.name.replace(/\.[^/.]+$/, '').slice(0, 80)
            : 'Untitled Asset'
          const res = await ingestAsset({
            file,
            filename: file.name || 'asset.png',
            title,
            kind: defaultSlot ? 'slot' : 'reference',
            slot: defaultSlot || undefined,
            source_label: sourceLabel,
          })
          lastAsset = res.asset
          if (res.dedupe_hit) dedupeCount += 1
          if (res.analyze_job) upsertJob(res.analyze_job)
        }
        onIngested(lastAsset)
        pushToast({
          tone: 'success',
          title:
            files.length === 1
              ? dedupeCount > 0
                ? 'Asset already in Vault (deduplicated)'
                : `Ingested ${lastAsset?.title || 'asset'}`
              : `Ingested ${files.length} assets (${dedupeCount} deduplicated)`,
          description: lastAsset ? `weft://asset/${lastAsset.id}` : undefined,
        })
      } catch (err) {
        pushToast({
          tone: 'error',
          title: 'Vault ingest failed',
          description: err instanceof Error ? err.message : String(err),
        })
      } finally {
        setBusy(false)
      }
    },
    [defaultSlot, onIngested, pushToast, readOnly, upsertJob],
  )

  const handleNativeImport = async () => {
    if (readOnly) return
    setBusy(true)
    try {
      const res = await host.importFiles({
        kind: defaultSlot ? 'slot' : 'reference',
        slot: defaultSlot || undefined,
        multiple: true,
      })
      if (!res) return
      if ('asset' in res) {
        if (res.analyze_job) upsertJob(res.analyze_job)
        onIngested(res.asset)
        pushToast({
          tone: 'success',
          title: res.dedupe_hit ? 'Deduplicated existing asset' : `Imported ${res.asset.title}`,
          description: `weft://asset/${res.asset.id}`,
        })
      } else {
        const normalizedJob = {
          ...res,
          progress: res.progress ?? (res.state === 'succeeded' ? 1 : 0),
          created_at: res.created_at || new Date().toISOString(),
        }
        upsertJob(normalizedJob)
        onIngested()
        pushToast({
          tone: normalizedJob.state === 'succeeded' ? 'success' : 'info',
          title:
            normalizedJob.state === 'succeeded'
              ? 'Desktop import complete'
              : 'Desktop import job started',
          description: normalizedJob.id,
        })
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Desktop file import failed',
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setBusy(false)
    }
  }

  const handlePasteAction = useCallback(
    async (event?: ClipboardEvent) => {
      if (readOnly) return
      setBusy(true)
      try {
        const res = await host.pasteToVault(event)
        if (!res) {
          if (!event) {
            pushToast({
              tone: 'info',
              title: 'No image found on clipboard',
              description: host.kind === 'browser' ? 'Press ⌘V / Ctrl+V with a copied image.' : undefined,
            })
          }
          return
        }
        if (res.analyze_job) upsertJob(res.analyze_job)
        onIngested(res.asset)
        pushToast({
          tone: 'success',
          title: res.dedupe_hit ? 'Clipboard image deduplicated' : `Pasted ${res.asset.title || res.asset.id}`,
          description: `weft://asset/${res.asset.id}`,
        })
      } catch (err) {
        pushToast({
          tone: 'error',
          title: 'Clipboard paste failed',
          description: err instanceof Error ? err.message : String(err),
        })
      } finally {
        setBusy(false)
      }
    },
    [onIngested, pushToast, readOnly, upsertJob],
  )

  useEffect(() => {
    const onWindowPaste = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target) || readOnly) return
      if (host.kind === 'mygo') {
        e.preventDefault()
        void handlePasteAction()
        return
      }
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
        f.type.startsWith('image/'),
      )
      if (files.length > 0) {
        e.preventDefault()
        void uploadBrowserFiles(files, 'clipboard')
      }
    }
    window.addEventListener('paste', onWindowPaste)
    return () => window.removeEventListener('paste', onWindowPaste)
  }, [handlePasteAction, readOnly, uploadBrowserFiles])

  return (
    <div
      onDragOver={(e) => {
        if (readOnly) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (readOnly) return
        const files = Array.from(e.dataTransfer?.files ?? [])
        if (files.length > 0) {
          void uploadBrowserFiles(files, 'upload')
        }
      }}
      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-xs transition-colors ${
        dragging
          ? 'border-[var(--info)] bg-[var(--info-bg)]'
          : 'border-[var(--border-strong)] bg-[var(--bg-elevated)]/60'
      }`}
    >
      <div className="flex items-center gap-2 text-[var(--text-secondary)]">
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--info)]" />
        ) : (
          <Upload className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        )}
        <span>
          {busy
            ? 'Ingesting into content-addressed Vault…'
            : 'Drop PNG / WebP / JPEG assets here or press ⌘V to paste from clipboard'}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif,video/*,audio/*"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (files.length > 0) void uploadBrowserFiles(files, 'upload')
          }}
        />

        {host.caps.nativeDialogs ? (
          <Button
            size="xs"
            variant="primary"
            disabled={readOnly || busy}
            onClick={() => void handleNativeImport()}
          >
            <FolderUp className="h-3 w-3" />
            Import Files…
          </Button>
        ) : (
          <Button
            size="xs"
            variant="primary"
            disabled={readOnly || busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3 w-3" />
            Upload Files
          </Button>
        )}

        <Button
          size="xs"
          variant="secondary"
          disabled={readOnly || busy}
          onClick={() => void handlePasteAction()}
          title="Paste clipboard image directly into Vault (⌘V)"
        >
          <ClipboardPaste className="h-3 w-3" />
          Paste (⌘V)
        </Button>
      </div>
    </div>
  )
}
