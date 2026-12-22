import { Plus, Shuffle } from 'lucide-react'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM18MusicT } from '../../i18n/m18MusicCopy'

interface MusicLibraryHeaderProps {
  hasTracks: boolean
  onShuffle: () => void
  onNewPlaylist: () => void
}

export function MusicLibraryHeader({
  hasTracks,
  onShuffle,
  onNewPlaylist,
}: MusicLibraryHeaderProps) {
  const t = useMusicMobileT()
  const tM18 = useM18MusicT()
  return (
    <header className="music-library-header flex flex-wrap items-end justify-between gap-4 px-4 pb-5 pt-5 md:px-8">
      <div className="min-w-0 max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--ink-2)]">
          {t('eyebrow')}
        </p>
        <h1 className="mt-1 text-[length:var(--text-display)] font-bold leading-tight tracking-[-0.035em] text-[var(--ink)]">
          {t('music')}
        </h1>
        <p
          data-testid="music-crate-subtitle"
          className="mt-1.5 text-sm leading-relaxed text-[var(--ink-2)]"
        >
          {tM18('crateSubtitle')}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          data-testid="music-shuffle"
          disabled={!hasTracks}
          onClick={onShuffle}
          className="inline-flex h-11 items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold text-[var(--ink)] shadow-[var(--shadow-card)] transition-colors hover:bg-[var(--bg-hover)] active:scale-[0.98] disabled:opacity-40"
        >
          <Shuffle className="h-4 w-4" />
          {t('shuffle')}
        </button>
        <button
          type="button"
          data-testid="music-new-playlist"
          aria-label={t('createPlaylist')}
          title={t('createPlaylist')}
          onClick={onNewPlaylist}
          className="inline-flex h-11 items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--ink)] hover:bg-[var(--bg-hover)]"
        >
          <Plus className="h-4 w-4" />
          <span className="max-md:hidden">{t('createPlaylist')}</span>
        </button>
      </div>
    </header>
  )
}
