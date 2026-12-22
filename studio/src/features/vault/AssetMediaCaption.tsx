import { Play, Star } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { getStageColor } from '../../design/stageColors'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { CAPTION_SCRIM, STAR_ON_SCRIM } from './cardTokens'
import { formatDurationMs } from './media/mediaKind'

interface AssetMediaCaptionProps {
  asset: AssetDTO
  variant: 'image' | 'video'
  palette: string[]
  /** `scrim`: dark gradient that slides in on hover/focus. `surface`: static row under the media. */
  tone: 'scrim' | 'surface'
}

/**
 * Caption for full-bleed image and video cards (#10). It is always mounted
 * (`image-caption-<id>`); on desktop it fades in on hover or keyboard focus, on phones it is a
 * static row below the media so it never covers the picture.
 */
export function AssetMediaCaption({ asset, variant, palette, tone }: AssetMediaCaptionProps) {
  const g = useGalleryT()
  const { lct } = useLibraryCraftT()
  const scrim = tone === 'scrim'
  const title = asset.title || asset.id
  const durationLabel = variant === 'video' ? formatDurationMs(asset.blob?.duration_ms) : ''

  return (
    <div
      data-testid={`image-caption-${asset.id}`}
      data-tone={tone}
      className={
        scrim
          ? 'weft-media-caption pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-2 px-3 pb-2 pt-8 text-white opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none'
          : 'weft-media-caption flex shrink-0 items-center justify-between gap-2 bg-[var(--bg-surface)] px-2.5 py-1.5 text-[var(--ink)]'
      }
      style={scrim ? { backgroundImage: CAPTION_SCRIM } : undefined}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className="weft-depth h-1.5 w-1.5 shrink-0 rounded-full ring-1 ring-white/45"
          style={{ backgroundColor: getStageColor(asset.stage) }}
        />
        <span className={`weft-media-caption-title min-w-0 truncate text-[11px] font-medium ${scrim ? 'text-white' : ''}`}>{title}</span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {palette.length > 0 && (
          <span
            role="img"
            aria-label={lct('card.paletteHint')}
            className="inline-flex items-center gap-0.5 rounded-full px-1 py-0.5"
          >
            {palette.map((hex) => (
              <span
                key={hex}
                className="h-2 w-2 rounded-full ring-1 ring-white/45"
                style={{ backgroundColor: hex }}
              />
            ))}
          </span>
        )}
        {variant === 'video' && (
          <span
            role="img"
            aria-label={g('card.videoDurationAria', { duration: durationLabel })}
            className={`inline-flex items-center gap-1 font-mono text-[10px] tabular-nums ${scrim ? 'text-white/90' : 'text-[var(--ink-2)]'}`}
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            {durationLabel}
          </span>
        )}
        {asset.rating > 0 && (
          <span
            data-testid={`tile-rating-${asset.id}`}
            role="img"
            aria-label={g('card.ratingAria', { rating: asset.rating })}
            style={scrim ? { color: STAR_ON_SCRIM } : undefined}
            className="inline-flex items-center gap-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--star)]"
          >
            <Star className="h-2.5 w-2.5 fill-current" />
            {asset.rating}
          </span>
        )}
      </div>
    </div>
  )
}
