import { AlertCircle, Music2 } from 'lucide-react'
import { EmptyState } from '../../components/ui/EmptyState'
import { Skeleton } from '../../components/ui/Skeleton'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'

/** Placeholder with the same silhouette as the real grid, so the page does not jump when data lands. */
export function MusicSkeleton() {
  const t = useMusicMobileT()
  return (
    <div data-testid="music-loading" role="status" aria-label={t('loading')} className="@container px-4 md:px-8">
      <div className="grid grid-cols-2 gap-3 @min-[480px]:grid-cols-3 @min-[480px]:gap-4 @min-[650px]:grid-cols-4 @min-[815px]:grid-cols-5">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} shape="block" h={180} radius="var(--radius-art)" />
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
      className="mx-4 flex flex-col items-center gap-3 rounded-3xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-6 py-10 text-center md:mx-8"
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
    <EmptyState
      testId="music-empty"
      icon={<Music2 className="h-5 w-5" aria-hidden="true" />}
      title={t('emptyLibrary')}
      body={t('emptyLibraryHint')}
      action={{ label: t('openLibrary'), onClick: onOpenLibrary }}
      variant="first-run"
    />
  )
}
