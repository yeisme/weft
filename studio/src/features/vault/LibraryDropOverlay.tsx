import { Loader2, UploadCloud } from 'lucide-react'
import { useI18n } from '../../i18n'

export interface LibraryDropOverlayProps {
  draggingOver: boolean
  uploading?: boolean
  uploadProgress?: { done: number; total: number } | null
}

export function LibraryDropOverlay({
  draggingOver,
  uploading = false,
  uploadProgress = null,
}: LibraryDropOverlayProps) {
  const { t } = useI18n()

  if (draggingOver) {
    return (
      <div
        data-testid="library-drop-overlay"
        className="weft-drop-sheet at-sheet at-fold pointer-events-none absolute inset-3 z-50 flex items-center justify-center rounded-[20px] border-2 border-dashed border-[var(--signal)] bg-[var(--bg-surface)]/92 p-6 text-center shadow-[var(--shadow-float)] backdrop-blur-md"
      >
        <div className="flex max-w-sm flex-col items-center gap-2.5">
          <span className="flex h-12 w-12 items-center justify-center rounded-[14px] border border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]">
            <UploadCloud className="h-6 w-6" />
          </span>
          <div className="text-sm font-semibold tracking-tight text-[var(--ink)]">
            {t('library.dropTitle')}
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--ink-2)]">
            {t('library.dropSubtitle')}
          </p>
        </div>
      </div>
    )
  }

  if (uploading && uploadProgress && uploadProgress.total > 0) {
    return (
      <div
        data-testid="library-upload-progress"
        className="pointer-events-none absolute left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[11px] font-medium text-[var(--ink)] shadow-[var(--shadow-float)]"
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--signal)]" />
        <span className="tabular-nums">
          {t('library.dropUploading', {
            done: Math.min(uploadProgress.done + 1, uploadProgress.total),
            total: uploadProgress.total,
          })}
        </span>
      </div>
    )
  }

  return null
}
