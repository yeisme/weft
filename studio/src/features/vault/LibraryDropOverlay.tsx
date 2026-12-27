import { Loader2 } from 'lucide-react'
import { useI18n } from '../../i18n'

export interface LibraryDropOverlayProps {
  draggingOver: boolean
  uploading?: boolean
  uploadProgress?: { done: number; total: number } | null
}

/** Files are held over the library: the whole page takes them. Afterwards one line says how far it got. */
export function LibraryDropOverlay({ draggingOver, uploading = false, uploadProgress = null }: LibraryDropOverlayProps) {
  const { t } = useI18n()
  if (draggingOver) {
    return (
      <div data-testid="library-drop-overlay" className="weft-drop-here">
        <p>{t('library.dropTitle')}</p>
        <small>{t('library.dropSubtitle')}</small>
      </div>
    )
  }
  if (!uploading || !uploadProgress || uploadProgress.total <= 0) return null
  return (
    <div data-testid="library-upload-progress" role="status" className="weft-popover pointer-events-none absolute top-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-[10px] px-3.5 py-2 text-[var(--ink)]">
      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--ink-3)]" />
      <span className="tabular-nums">{t('library.dropUploading', { done: Math.min(uploadProgress.done + 1, uploadProgress.total), total: uploadProgress.total })}</span>
    </div>
  )
}
