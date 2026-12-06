import { useCallback, useEffect, useRef, useState } from 'react'
import { ingestAsset } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
}

interface UseVaultIngestOptions {
  defaultSlot?: string
  writeDisabled: boolean
  onIngested: () => void
}

export function useVaultIngest({
  defaultSlot,
  writeDisabled,
  onIngested,
}: UseVaultIngestOptions) {
  const { locale } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const upsertJob = useUIStore((s) => s.upsertJob)
  const studioActionSignal = useUIStore((s) => s.studioActionSignal)

  const [draggingOver, setDraggingOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)
  const lastSignalSeqRef = useRef(studioActionSignal?.seq ?? 0)

  const uploadBrowserFiles = useCallback(
    async (files: File[], sourceLabel: 'upload' | 'clipboard' = 'upload') => {
      if (writeDisabled || files.length === 0) return
      setUploading(true)
      let lastAsset: AssetDTO | undefined
      let dedupeCount = 0
      try {
        for (const file of files) {
          const title = file.name
            ? file.name.replace(/\.[^/.]+$/, '').slice(0, 80)
            : locale === 'zh-CN'
              ? '未命名视觉资产'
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
        onIngested()
        pushToast({
          tone: 'success',
          title:
            locale === 'zh-CN'
              ? files.length === 1
                ? dedupeCount > 0
                  ? '暗房已存在相同资产（自动去重）'
                  : `已导入「${lastAsset?.title || '视觉资产'}」`
                : `已导入 ${files.length} 项视觉资产`
              : files.length === 1
                ? dedupeCount > 0
                  ? 'Asset deduplicated'
                  : `Imported ${lastAsset?.title || 'asset'}`
                : `Imported ${files.length} assets`,
        })
      } catch (err) {
        pushToast({
          tone: 'error',
          title: locale === 'zh-CN' ? '导入失败' : 'Vault ingest failed',
          description: err instanceof Error ? err.message : String(err),
        })
      } finally {
        setUploading(false)
      }
    },
    [defaultSlot, locale, onIngested, pushToast, upsertJob, writeDisabled],
  )

  const handleImportTrigger = useCallback(async () => {
    if (writeDisabled) return
    if (host.caps.nativeDialogs) {
      setUploading(true)
      try {
        const res = await host.importFiles({
          kind: defaultSlot ? 'slot' : 'reference',
          slot: defaultSlot || undefined,
          multiple: true,
        })
        if (!res) return
        if ('asset' in res) {
          if (res.analyze_job) upsertJob(res.analyze_job)
          onIngested()
          pushToast({
            tone: 'success',
            title:
              locale === 'zh-CN'
                ? `已导入「${res.asset.title || res.asset.id}」`
                : `Imported ${res.asset.title || res.asset.id}`,
          })
        } else {
          upsertJob({
            ...res,
            progress: res.progress ?? (res.state === 'succeeded' ? 1 : 0),
            created_at: res.created_at || new Date().toISOString(),
          })
          onIngested()
        }
      } catch (err) {
        pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
      } finally {
        setUploading(false)
      }
      return
    }
    fileInputRef.current?.click()
  }, [defaultSlot, locale, onIngested, pushToast, upsertJob, writeDisabled])

  const handlePasteAction = useCallback(
    async (event?: ClipboardEvent) => {
      if (writeDisabled) return
      setUploading(true)
      try {
        const res = await host.pasteToVault(event)
        if (!res) {
          if (!event) {
            pushToast({
              tone: 'info',
              title: locale === 'zh-CN' ? '剪贴板中未检测到图片' : 'No image found on clipboard',
            })
          }
          return
        }
        if (res.analyze_job) upsertJob(res.analyze_job)
        onIngested()
        pushToast({
          tone: 'success',
          title:
            locale === 'zh-CN'
              ? `已粘贴导入「${res.asset.title || res.asset.id}」`
              : `Pasted ${res.asset.title || res.asset.id}`,
        })
      } catch (err) {
        pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
      } finally {
        setUploading(false)
      }
    },
    [locale, onIngested, pushToast, upsertJob, writeDisabled],
  )

  useEffect(() => {
    if (
      studioActionSignal &&
      studioActionSignal.kind === 'vault-import' &&
      studioActionSignal.seq !== lastSignalSeqRef.current
    ) {
      lastSignalSeqRef.current = studioActionSignal.seq
      void handleImportTrigger()
    }
  }, [handleImportTrigger, studioActionSignal])

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target) || writeDisabled) return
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
    const onDragEnter = (e: DragEvent) => {
      if (writeDisabled || !e.dataTransfer?.types?.includes('Files')) return
      e.preventDefault()
      dragDepthRef.current += 1
      setDraggingOver(true)
    }
    const onDragOver = (e: DragEvent) => {
      if (writeDisabled || !e.dataTransfer?.types?.includes('Files')) return
      e.preventDefault()
    }
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
      if (dragDepthRef.current === 0) setDraggingOver(false)
    }
    const onDrop = (e: DragEvent) => {
      e.preventDefault()
      dragDepthRef.current = 0
      setDraggingOver(false)
      if (writeDisabled) return
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length > 0) void uploadBrowserFiles(files, 'upload')
    }
    window.addEventListener('paste', onPaste)
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [handlePasteAction, uploadBrowserFiles, writeDisabled])

  return {
    fileInputRef,
    draggingOver,
    uploading,
    uploadBrowserFiles,
    handleImportTrigger,
    handlePasteAction,
  }
}
