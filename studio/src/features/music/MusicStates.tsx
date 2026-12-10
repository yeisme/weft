import { AlertCircle, Music2 } from 'lucide-react'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'

/** Placeholder with the same silhouette as the real grid, so the page does not jump when data lands. */
export function MusicSkeleton() {
  const t = useMusicMobileT()
  return (
    <div data-testid="music-loading" role="status" aria-label={t('loading')} className="px-4 sm:px-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="aspect-square animate-pulse rounded-[20px] bg-[var(--bg-active)]" />
        ))}
      </div>
    </div>
  )
}

export function MusicError({ onRetry }: { onRetry: () => void }) {
  const t = useMusicMobileT()
  return (
    <div
      data-testid="music-error"
      role="alert"
      className="mx-4 flex flex-col items-center gap-3 rounded-3xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-6 py-10 text-center sm:mx-8"
    >
      <AlertCircle className="h-7 w-7 text-[var(--danger)]" aria-hidden="true" />
      <p className="text-sm font-medium text-[var(--ink)]">{t('libraryError')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="h-9 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)]"
      >
        {t('retry')}
      </button>
    </div>
  )
}

export function MusicEmpty({ onOpenLibrary }: { onOpenLibrary: () => void }) {
  const t = useMusicMobileT()
  return (
    <div
      data-testid="music-empty"
      className="mx-4 flex flex-col items-center gap-3 rounded-3xl border border-dashed border-[var(--line-strong)] px-6 py-14 text-center sm:mx-8"
    >
      <Music2 className="h-8 w-8 text-[var(--ink-2)]" aria-hidden="true" />
      <p className="text-base font-semibold text-[var(--ink)]">{t('emptyLibrary')}</p>
      <p className="max-w-sm text-sm text-[var(--ink-2)]">{t('emptyLibraryHint')}</p>
      <button
        type="button"
        onClick={onOpenLibrary}
        className="mt-1 h-10 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)]"
      >
        {t('openLibrary')}
      </button>
    </div>
  )
}
