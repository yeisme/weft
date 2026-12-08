import { Play, Star } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import type { TileDensity } from '../../state/libraryZoom'
import type { CardScale } from '../../state/ui'
import {
  CodeCardPreview,
  CompactDocCardPreview,
  EditorialDocCardPreview,
} from './AssetCardDocPreviews'
import { AudioCardPreview } from './AudioCardPreview'
import { formatDurationMs, resolveAssetMediaKind } from './media/mediaKind'

const STAGE_DOT_COLOR: Record<AssetStage, string> = {
  spark: '#7A7973',
  curated: '#2D6AE6',
  building: '#D95D39',
  realized: '#149A6E',
  monetized: '#C58319',
}

export interface AssetCardPreviewProps {
  asset: AssetDTO
  cardScale?: CardScale
  density?: TileDensity
}

export function AssetCardPreview({
  asset,
  cardScale = 'md',
  density,
}: AssetCardPreviewProps) {
  const { lct } = useLibraryCraftT()
  const effectiveDensity: TileDensity =
    density ?? (cardScale === 'sm' ? 'compact' : cardScale === 'lg' ? 'hero' : 'standard')
  const isCompact = effectiveDensity === 'compact'
  const isHero = effectiveDensity === 'hero'

  const kind = resolveAssetMediaKind(asset)
  const stageColor = STAGE_DOT_COLOR[asset.stage] ?? '#7A7973'
  const thumbUrl = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const isCode =
    kind === 'document' &&
    Boolean(asset.language) &&
    asset.language !== 'markdown' &&
    asset.language !== 'md' &&
    asset.language !== 'text'
  const isWeb = kind === 'document' && !isCode && asset.source_type === 'web'
  const isAiOrigin =
    asset.source_type === 'ai_chat' ||
    asset.source_type === 'cli' ||
    asset.source_type === 'mcp' ||
    asset.source_type === 'skill'

  const allTags = (asset.tags ?? []).map(formatTagLabel)
  const topTags = allTags.slice(0, isHero ? 4 : 2)
  const extraTagCount = Math.max(0, allTags.length - topTags.length)
  const palette = (asset.blob?.palette ?? []).slice(0, isHero ? 5 : 4)

  if (kind === 'image') {
    return (
      <div
        className={`relative h-full w-full overflow-hidden bg-[var(--bg-rail)] ${
          isCompact ? 'rounded-[10px]' : 'rounded-[12px]'
        }`}
      >
        <img
          src={thumbUrl}
          alt={asset.title || asset.id}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-[1.025]"
        />
        <div
          data-testid={`image-caption-${asset.id}`}
          className={`pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 border-t border-white/12 bg-black/52 px-2.5 py-1.5 backdrop-blur-md transition-opacity duration-150 ${
            isCompact ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
          }`}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full ring-1 ring-white/45"
              style={{ backgroundColor: stageColor }}
            />
            <span className="truncate text-[11px] font-medium text-white">
              {asset.title || asset.id}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {!isCompact && palette.length > 0 && (
              <span aria-label={lct('card.paletteHint')} className="inline-flex items-center gap-0.5">
                {palette.slice(0, isHero ? 4 : 3).map((hex) => (
                  <span
                    key={hex}
                    className="h-2 w-2 rounded-full ring-1 ring-white/45"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
            )}
            {asset.rating > 0 && (
              <span
                data-testid={`tile-rating-${asset.id}`}
                className="inline-flex items-center gap-0.5 font-mono text-[10px] font-medium tabular-nums text-[#f5b942]"
              >
                <Star className="h-2.5 w-2.5 fill-current" />
                {asset.rating}
              </span>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (kind === 'video') {
    return (
      <div
        className={`relative h-full w-full overflow-hidden bg-[#141413] ${
          isCompact ? 'rounded-[10px]' : 'rounded-[12px]'
        }`}
      >
        <img
          src={thumbUrl}
          alt={asset.title || asset.id}
          loading="lazy"
          className="h-full w-full object-cover opacity-92 transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-[1.025] group-hover:opacity-100"
        />
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 border-t border-white/12 bg-black/58 px-2.5 py-1.5 backdrop-blur-md transition-opacity duration-150 ${
            isCompact ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
          }`}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full ring-1 ring-white/45"
              style={{ backgroundColor: stageColor }}
            />
            <span className="truncate text-[11px] font-medium text-white">
              {asset.title || asset.id}
            </span>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums text-white/90">
            <Play className="h-2.5 w-2.5 fill-current" />
            {formatDurationMs(asset.blob?.duration_ms)}
          </span>
        </div>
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
    return (
      <CompactDocCardPreview
        asset={asset}
        kind={kind}
        isCode={isCode}
        isWeb={isWeb}
        stageColor={stageColor}
      />
    )
  }

  if (kind === 'interactive') {
    const desc = asset.summary || asset.excerpt || asset.note || ''
    return (
      <div className="flex h-full w-full flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg-rail)]/80 px-2.5 py-1.5">
          <div className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" />
            <span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" />
            <span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" />
          </div>
          <span className="flex items-center gap-1.5">
            <span className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-px text-[10px] font-medium text-[var(--ink-2)]">
              {lct('card.interactiveBadge')}
            </span>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: stageColor }} />
          </span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-between gap-2 p-3">
          {palette.length > 0 ? (
            <div className="flex h-2 w-full overflow-hidden rounded-full border border-[var(--line)]">
              {palette.map((hex) => (
                <span key={hex} className="h-full flex-1" style={{ backgroundColor: hex }} />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)]/80 p-1.5">
              <span className="col-span-2 h-2 rounded-full bg-[var(--bg-active)]" />
              <span className="h-2 rounded-full bg-[var(--bg-well)]" />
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
              {desc || lct('card.emptySnippet')}
            </p>
          </div>

          <div className="flex items-center justify-between gap-1.5 pr-8 text-[10px] text-[var(--ink-3)]">
            <div className="flex min-w-0 items-center gap-1 overflow-hidden">
              {topTags.map((tag) => (
                <span
                  key={tag}
                  className="truncate rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]"
                >
                  #{tag}
                </span>
              ))}
              {extraTagCount > 0 && <span className="shrink-0">+{extraTagCount}</span>}
            </div>
            {asset.rating > 0 && (
              <span
                data-testid={`tile-rating-${asset.id}`}
                className="inline-flex shrink-0 items-center gap-0.5 font-mono tabular-nums text-[var(--star)]"
              >
                <Star className="h-2.5 w-2.5 fill-current" />
                {asset.rating}
              </span>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (isCode) {
    return <CodeCardPreview asset={asset} stageColor={stageColor} isHero={isHero} />
  }

  return (
    <EditorialDocCardPreview
      asset={asset}
      isWeb={isWeb}
      isAiOrigin={isAiOrigin}
      isHero={isHero}
      stageColor={stageColor}
      topTags={topTags}
      extraTagCount={extraTagCount}
    />
  )
}
