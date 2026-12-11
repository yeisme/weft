import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { tonalStyle } from './musicTint'
import './musicCraft.css'

interface VinylDiscArtworkProps {
  track: AudioTrackDTO
  playing: boolean
}

export function VinylDiscArtwork({ track, playing }: VinylDiscArtworkProps) {
  const t = useM18MusicT()

  return (
    <div
      data-testid="vinyl-disc-artwork"
      role="img"
      aria-label={t('vinylArtwork', { title: track.title })}
      style={tonalStyle(track.accent_color)}
      className="relative flex aspect-square w-[min(74vw,21rem)] shrink-0 items-center justify-center rounded-full"
    >
      <div
        className={`music-vinyl-disc relative flex h-full w-full items-center justify-center rounded-full music-vinyl-spin ${
          playing ? '' : 'music-vinyl-paused'
        }`}
      >
        <div className="music-cover h-[38%] w-[38%] overflow-hidden rounded-full border-2 border-black/40 shadow-inner">
          {track.cover_url ? (
            <img src={track.cover_url} alt="" className="h-full w-full object-cover" />
          ) : (
            <span aria-hidden="true" className="text-2xl">
              ♫
            </span>
          )}
        </div>
        <span
          aria-hidden="true"
          className="absolute h-3 w-3 rounded-full border border-white/25 bg-[var(--bg-canvas)]"
        />
      </div>
      <div
        aria-hidden="true"
        className="music-vinyl-sheen pointer-events-none absolute inset-0 rounded-full"
      />
    </div>
  )
}
