import { clipboardFiles } from './media/mediaKind'
import { formatCopy } from '../../i18n/formatCopy'
import { isWeftAPIError } from '../../api/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ingestAsset } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { readPaste } from '../ai/layer/pasted'
import { useTakeLinks } from '../ai/layer/useStartResearch'
import { isInternalWeftDrag } from './dragPayload'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
}

interface UseLibraryIngestOptions {
  collectionId?: string
  writeDisabled: boolean
  onIngested: (asset?: AssetDTO) => void
}

/** Files, or an address dragged out of another window. */
function canTake(dt: DataTransfer | null | undefined): boolean {
  if (!dt) return false
  const types = Array.from(dt.types ?? [])
  return types.includes('Files') || types.includes('text/uri-list') || (dt.files?.length ?? 0) > 0
}

export function useLibraryIngest({
  collectionId,
  writeDisabled,
  onIngested,
}: UseLibraryIngestOptions) {
  const { locale, t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)

  const [draggingOver, setDraggingOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)
  /** A drag that began on this page, such as an entry of the side bar, brings nothing new. */
  const ownDragRef = useRef(false)

  const uploadFiles = useCallback(
    async (files: File[], sourceLabel: 'upload' | 'clipboard' = 'upload') => {
      if (writeDisabled || files.length === 0) return
      setUploading(true)
      setUploadProgress({ done: 0, total: files.length })
      let lastAsset: AssetDTO | undefined
      let dedupeCount = 0
      let imported = 0
      try {
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i]!
          const title = file.name ? file.name.replace(/\.[^/.]+$/, '').slice(0, 80) : 'Untitled'
          const res = await ingestAsset({
            file,
            filename: file.name || 'asset.bin',
            title,
            stage: 'spark',
            source_type: 'local',
            source_label: sourceLabel,
            collection_id: collectionId || undefined,
          }).catch(err => {
            if (!isWeftAPIError(err) || (err.status !== 413 && err.code !== 'PAYLOAD_TOO_LARGE')) throw err
            pushToast({ tone: 'error', title: formatCopy(locale).tooLarge(file.name) })
            return null
          })
          setUploadProgress({ done: i + 1, total: files.length })
          if (!res) continue
          imported++
          lastAsset = res.asset
          if (res.deduplicated || res.dedupe_hit) dedupeCount += 1
        }
        if (!imported) return
        onIngested(lastAsset)
        pushToast({
          tone: 'success',
          title:
            files.length === 1
              ? dedupeCount > 0
                ? t('library.deduplicated')
                : t('library.importedOne', { title: lastAsset?.title || 'Asset' })
              : t('library.importedMany', { count: imported }),
        })
      } catch (err) {
        pushToast({
          tone: 'error',
          ...formatActionError(err, t('common.actionFailed')),
        })
      } finally {
        setUploading(false)
        setUploadProgress(null)
      }
    },
    [collectionId, locale, onIngested, pushToast, t, writeDisabled],
  )

  const handleImportTrigger = useCallback(async () => {
    if (writeDisabled) return
    if (host.caps.nativeDialogs) {
      setUploading(true)
      try {
        const res = await host.importFiles({ stage: 'spark', collectionId, multiple: true })
        if (!res) return
        if ('asset' in res) {
          onIngested(res.asset)
          pushToast({
            tone: 'success',
            title: t('library.importedOne', { title: res.asset.title || res.asset.id }),
          })
        } else {
          onIngested()
        }
      } catch (err) {
        pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      } finally {
        setUploading(false)
      }
      return
    }
    fileInputRef.current?.click()
  }, [collectionId, onIngested, pushToast, t, writeDisabled])

  const handlePaste = useCallback(
    async (event?: ClipboardEvent) => {
      if (writeDisabled) return
      setUploading(true)
      try {
        const res = await host.pasteToVault(event)
        if (!res) return
        onIngested(res.asset)
        pushToast({
          tone: 'success',
          title: t('library.importedOne', { title: res.asset.title || res.asset.id }),
        })
      } catch (err) {
        pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      } finally {
        setUploading(false)
      }
    },
    [onIngested, pushToast, t, writeDisabled],
  )

  const takeLinks = useTakeLinks()
  const keepLinks = useCallback((text: string): boolean => {
    const got = readPaste(text)
    if (!got || !('links' in got) || got.links.some((link) => link.url.startsWith(location.origin))) return false
    takeLinks(got.links.map((link) => link.url), { origin: 'library', collectionId }).then(() => onIngested(), (err) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }))
    return true
  }, [collectionId, onIngested, pushToast, t, takeLinks])

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target) || writeDisabled) return
      if (clipboardFiles(e.clipboardData).length === 0 && keepLinks(e.clipboardData?.getData('text/plain') ?? '')) {
        e.preventDefault()
        return
      }
      if (host.kind === 'mygo') {
        e.preventDefault()
        void handlePaste()
        return
      }
      const files = clipboardFiles(e.clipboardData)
      if (files.length > 0) {
        e.preventDefault()
        void uploadFiles(files, 'clipboard')
      }
    }
    const onDragStart = () => { ownDragRef.current = true }
    const onDragEnd = () => { ownDragRef.current = false }
    const onDragEnter = (e: DragEvent) => {
      if (ownDragRef.current || isInternalWeftDrag(e.dataTransfer)) return
      if (writeDisabled || !canTake(e.dataTransfer)) return
      e.preventDefault()
      dragDepthRef.current += 1
      setDraggingOver(true)
    }
    const onDragOver = (e: DragEvent) => {
      if (ownDragRef.current || isInternalWeftDrag(e.dataTransfer)) return
      if (writeDisabled || !canTake(e.dataTransfer)) return
      e.preventDefault()
    }
    const onDragLeave = (e: DragEvent) => {
      if (isInternalWeftDrag(e.dataTransfer)) return
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
      if (dragDepthRef.current === 0) setDraggingOver(false)
    }
    const onDrop = (e: DragEvent) => {
      if (ownDragRef.current || isInternalWeftDrag(e.dataTransfer)) {
        dragDepthRef.current = 0
        setDraggingOver(false)
        return
      }
      e.preventDefault()
      dragDepthRef.current = 0
      setDraggingOver(false)
      if (writeDisabled) return
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length > 0) void uploadFiles(files, 'upload')
      else keepLinks(e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '')
    }
    window.addEventListener('paste', onPaste)
    window.addEventListener('dragstart', onDragStart)
    window.addEventListener('dragend', onDragEnd)
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('paste', onPaste)
      window.removeEventListener('dragstart', onDragStart)
      window.removeEventListener('dragend', onDragEnd)
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [handlePaste, keepLinks, uploadFiles, writeDisabled])

  return {
    fileInputRef,
    draggingOver,
    uploading,
    uploadProgress,
    uploadFiles,
    handleImportTrigger,
  }
}
