import { useState } from 'react'
import { Image as ImageIcon, Star } from 'lucide-react'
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
import { CodeStageCard } from './CodeStageCard'
import { CardTags, CompactDocCardPreview } from './AssetCardDocPreviews'
import { AssetMediaCaption } from './AssetMediaCaption'
import { LottieLazyTile } from './media/LottieLazyTile'
import { isLottieJsonAsset, isSvgAsset, resolveAssetMediaKind } from './media/mediaKind'
import { SandboxedAnimatedSvgTile } from './media/SandboxedAnimatedSvgTile'
import { VideoHoverScrubPreview } from './media/VideoHoverScrubPreview'
import { PaperNoteCard } from './PaperNoteCard'

export interface AssetCardPreviewProps {
  asset: AssetDTO
  cardScale?: CardScale
  density?: TileDensity
  frameless?: boolean
}

/**
 * Frameless editorial cards (#09–#13) + Wave 4B hover-scrub video, sandboxed animated SVG,
 * and lazy-chunked Lottie tiles: one stroke on the tile root, nothing framed inside.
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
  const allTags = (asset.tags ?? []).filter((tag) => tag.ns !== 'lang').map(formatTagLabel)
  const topTags = allTags.slice(0, isHero ? 4 : 2)
  const extraTagCount = Math.max(0, allTags.length - topTags.length)
  // Captions surface at most five palette dots (#10), for every density.
  const palette = (asset.blob?.palette ?? []).slice(0, 5)

  if (kind === 'video') {
    return (
      <VideoHoverScrubPreview
        asset={asset}
        frameless={frameless}
        isCompact={isCompact}
        isMobile={isMobile}
        palette={palette}
      />
    )
  }

  if (kind === 'image') {
    if (isSvgAsset(asset)) {
      return (
        <SandboxedAnimatedSvgTile
          asset={asset}
          frameless={frameless}
          isCompact={isCompact}
          isMobile={isMobile}
          palette={palette}
        />
      )
    }
    const captionInline = isMobile && !isCompact
    return (
      <div className="flex h-full w-full flex-col overflow-hidden rounded-[inherit]">
        <div className="weft-media-mat at-mat relative min-h-0 flex-1 overflow-hidden bg-[var(--bg-rail)]">
          {thumbFailed ? (
            <div
              data-testid={`asset-thumb-fallback-${asset.id}`}
              className="weft-media-placeholder flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--bg-well)] text-[var(--ink-3)]"
            >
              <ImageIcon className="h-6 w-6 opacity-70" />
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
              className="h-full w-full object-cover weft-tile-media"
            />
          )}
          {!frameless && !captionInline && (
            <AssetMediaCaption
              asset={asset}
              variant="image"
              palette={isCompact ? [] : palette}
              tone="scrim"
            />
          )}
        </div>
        {!frameless && captionInline && (
          <AssetMediaCaption asset={asset} variant="image" palette={[]} tone="surface" />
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

  if (isLottieJsonAsset(asset)) {
    return <LottieLazyTile asset={asset} isHero={isHero} topTags={topTags} extraTagCount={extraTagCount} />
  }

  if (kind === 'interactive') {
    return <InteractiveCardPreview asset={asset} isHero={isHero} palette={palette} body={getAssetBody(asset)} topTags={topTags} extraTagCount={extraTagCount} />
  }

  if (isCode) return <CodeStageCard asset={asset} isHero={isHero} topTags={topTags} extraTagCount={extraTagCount} />

  if (isWebClip(asset)) {
    return <BookmarkCard asset={asset} isHero={isHero} charCount={getCharCount(asset)} topTags={topTags} extraTagCount={extraTagCount} />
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

/** HTML / interactive prototypes: only show palette samples when the asset supplied them. */
function InteractiveCardPreview({
  asset,
  isHero,
  palette,
  body,
  topTags,
  extraTagCount,
}: {
  asset: AssetDTO
  isHero: boolean
  palette: string[]
  body: string
  topTags: string[]
  extraTagCount: number
}) {
  const { lct } = useLibraryCraftT()
  const badge = useSourceBadge(asset, 'interactive', false)
  return (
    <div className="weft-doc-sheet h-full w-full">
      <div className="weft-doc-front h-full">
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

        <div className="weft-doc-title line-clamp-2 text-[var(--ink)]">{asset.title || asset.id}</div>
        <div className="weft-doc-body text-[var(--ink-2)]">
          <p className={isHero ? 'line-clamp-5' : 'line-clamp-3'}>{body || lct('card.emptySnippet')}</p>
        </div>
        {palette.length > 0 && (
          <div aria-hidden="true" className="flex gap-1">
            {palette.map((hex, i) => (
              <span key={i} className="h-3 w-3 rounded-full" style={{ backgroundColor: hex }} />
            ))}
          </div>
        )}
        <div className="weft-doc-meta text-[var(--ink-2)]">
          {asset.language && <span className="shrink-0 font-mono uppercase text-[var(--signal)]">{asset.language}</span>}
          <CardTags tags={topTags} extra={extraTagCount} />
        </div>
      </div>
    </div>
  )
}
