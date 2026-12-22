import { Plus, Shuffle } from 'lucide-react'
import { Button } from '../../components/ui/Button'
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
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pb-4 pt-3 md:px-8">
      {/* The same three roles as PageFrame: kicker, serif title, one-line standfirst. */}
      <div className="min-w-0 max-w-2xl">
        <p className="at-kicker mb-1">{t('eyebrow')}</p>
        <h1 className="at-section leading-snug">{t('music')}</h1>
        <p data-testid="music-crate-subtitle" className="at-standfirst mt-0.5">
          {tM18('crateSubtitle')}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button size="sm" className="max-md:h-11 max-md:px-4" data-testid="music-shuffle" disabled={!hasTracks} onClick={onShuffle}>
          <Shuffle className="h-3.5 w-3.5" />
          <span>{t('shuffle')}</span>
        </Button>
        <Button
          size="sm"
          className="max-md:h-11 max-md:px-4"
          data-testid="music-new-playlist"
          aria-label={t('createPlaylist')}
          title={t('createPlaylist')}
          onClick={onNewPlaylist}
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="max-md:hidden">{t('createPlaylist')}</span>
        </Button>
      </div>
    </header>
  )
}
