import { useState } from 'react'
import { Film, Image as ImageIcon, Star } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { useIsMobile } from '../../app/useIsMobile'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import type { TileDensity } from '../../state/libraryZoom'
import type { CardScale } from '../../state/ui'
import { getStageColor } from '../../design/stageColors'
import { AudioCardPreview } from './AudioCardPreview'
import { BookmarkCard } from './BookmarkCard'
import { getAssetBody, getCharCount, isCodeDocument, isWebClip, SourceBadge, useSourceBadge } from './cardHelpers'
import { VIDEO_STAGE_BG } from './cardTokens'
import { CodeStageCard } from './CodeStageCard'
import { CompactDocCardPreview } from './AssetCardDocPreviews'
import { AssetMediaCaption } from './AssetMediaCaption'
import { resolveAssetMediaKind } from './media/mediaKind'
import { PaperNoteCard } from './PaperNoteCard'

export interface AssetCardPreviewProps {
  asset: AssetDTO
  cardScale?: CardScale
  density?: TileDensity
  frameless?: boolean
}

/**
 * Frameless editorial cards (#09–#13): one stroke on the tile root, nothing framed inside.
 * Image and video tiles are full-bleed with a hover/focus caption (#10).
 */
export function AssetCardPreview({ asset, cardScale = 'md', density, frameless = false }: AssetCardPreviewProps) {
  const isMobile = useIsMobile()
  const effectiveDensity: TileDensity =
    density ?? (cardScale === 'sm' ? 'compact' : cardScale === 'lg' ? 'hero' : 'standard')
  const isCompact = effectiveDensity === 'compact'
  const isHero = effectiveDensity === 'hero'

  const kind = resolveAssetMediaKind(asset)
  const [failedThumb, setFailedThumb] = useState<string | null>(null)
  const stageColor = getStageColor(asset.stage)
  const thumbUrl = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const thumbFailed = failedThumb === thumbUrl
  const isCode = isCodeDocument(asset)
  const allTags = (asset.tags ?? []).map(formatTagLabel)
  const topTags = allTags.slice(0, isHero ? 4 : 2)
  const extraTagCount = Math.max(0, allTags.length - topTags.length)
  // Captions surface at most five palette dots (#10), for every density.
  const palette = (asset.blob?.palette ?? []).slice(0, 5)

  if (kind === 'image' || kind === 'video') {
    // Phones have no hover: the caption becomes a static row under the media instead of a scrim.
    const captionInline = isMobile && !isCompact
    return (
      <div
        className="flex h-full w-full flex-col overflow-hidden rounded-[inherit]"
        style={kind === 'video' ? { backgroundColor: VIDEO_STAGE_BG } : undefined}
      >
        <div className="relative min-h-0 flex-1 overflow-hidden bg-[var(--bg-rail)]">
          {thumbFailed ? (
            <div
              data-testid={`asset-thumb-fallback-${asset.id}`}
              className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--bg-well)] text-[var(--ink-3)]"
            >
              {kind === 'video' ? (
                <Film className="h-6 w-6 opacity-70" />
              ) : (
                <ImageIcon className="h-6 w-6 opacity-70" />
              )}
              <span className="max-w-[82%] truncate text-[10px] font-medium text-[var(--ink-2)]">
                {asset.title || asset.id}
              </span>
            </div>
          ) : (
            <img
              src={thumbUrl}
              alt={asset.title || asset.id}
              loading="lazy"
              onError={() => setFailedThumb(thumbUrl)}
              className={`h-full w-full object-cover transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-[1.025] motion-reduce:transition-none ${
                kind === 'video' ? 'opacity-92 group-hover:opacity-100' : ''
              }`}
            />
          )}
          {kind === 'video' && (
            <span
              aria-hidden="true"
              className="absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/45 text-white transition-opacity duration-[var(--dur-micro)] group-hover:opacity-0 motion-reduce:transition-none"
            >
              <svg viewBox="0 0 12 12" className="h-3 w-3 fill-current">
                <path d="M3.5 2.2v7.6L10 6z" />
              </svg>
            </span>
          )}
          {!frameless && !captionInline && (
            <AssetMediaCaption
              asset={asset}
              variant={kind === 'video' ? 'video' : 'image'}
              palette={isCompact ? [] : palette}
              tone="scrim"
            />
          )}
        </div>
        {!frameless && captionInline && (
          <AssetMediaCaption asset={asset} variant={kind === 'video' ? 'video' : 'image'} palette={[]} tone="surface" />
        )}
      </div>
    )
  }

  if (kind === 'audio') {
    return (
      <AudioCardPreview
        asset={asset}
        stageColor={stageColor}
        topTags={isCompact ? [] : topTags}
        cardScale={isCompact ? 'sm' : isHero ? 'lg' : 'md'}
      />
    )
  }

  if (isCompact) {
    return <CompactDocCardPreview asset={asset} kind={kind} isCode={isCode} />
  }

  if (kind === 'interactive') {
    return <InteractiveCardPreview asset={asset} isHero={isHero} palette={palette} body={getAssetBody(asset)} />
  }

  if (isCode) return <CodeStageCard asset={asset} isHero={isHero} />

  if (isWebClip(asset)) {
    return <BookmarkCard asset={asset} isHero={isHero} charCount={getCharCount(asset)} />
  }

  return (
    <PaperNoteCard
      asset={asset}
      isHero={isHero}
      topTags={topTags}
      extraTagCount={extraTagCount}
      charCount={getCharCount(asset)}
    />
  )
}

/** HTML / interactive prototypes: a quiet placeholder sketch plus prose, no title-bar chrome. */
function InteractiveCardPreview({
  asset,
  isHero,
  palette,
  body,
}: {
  asset: AssetDTO
  isHero: boolean
  palette: string[]
  body: string
}) {
  const { lct } = useLibraryCraftT()
  const badge = useSourceBadge(asset, 'interactive', false)
  return (
    <div className="flex h-full w-full flex-col gap-2 p-3">
      <div className="flex min-w-0 items-center justify-between gap-2 pr-6">
        <SourceBadge icon={badge.icon} label={lct('card.interactiveBadge')} />
        {asset.rating > 0 && (
          <span
            data-testid={`tile-rating-${asset.id}`}
            className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]"
          >
            <Star className="h-2.5 w-2.5 fill-current" />
            {asset.rating}
          </span>
        )}
      </div>

      {palette.length > 0 ? (
        <div aria-hidden="true" className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full">
          {palette.map((hex) => (
            <span key={hex} className="h-full flex-1 rounded-full" style={{ backgroundColor: hex }} />
          ))}
        </div>
      ) : (
        <div aria-hidden="true" className="grid grid-cols-3 gap-1.5 rounded-[8px] bg-[var(--bg-well)] p-2">
          <span className="col-span-2 h-2 rounded-full bg-[var(--bg-active)]" />
          <span className="h-2 rounded-full bg-[var(--bg-active)]/60" />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="line-clamp-1 break-words text-xs font-semibold text-[var(--ink)]">
          {asset.title || asset.id}
        </div>
        <p
          className={`weft-fade-bottom mt-1 break-words text-[11px] leading-relaxed text-[var(--ink-2)] ${
            isHero ? 'line-clamp-5' : 'line-clamp-3'
          }`}
        >
          {body || lct('card.emptySnippet')}
        </p>
      </div>
    </div>
  )
}
