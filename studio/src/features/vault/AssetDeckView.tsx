import { useEffect, useRef, useState } from 'react'
import { Check, Film, Image as ImageIcon, Star } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { AssetCardPreview } from './AssetCardPreview'
import type { StructuralAssetViewProps } from './AssetLedgerView'
import { markInternalDragEnd, resolveDraggedAssetIds, writeAssetDragPayload } from './dragPayload'
import { resolveAssetMediaKind } from './media/mediaKind'

/**
 * Editorial Specimen Deck: clean, adaptive specimen cards with uniform 1px outer borders,
 * zero box-in-box nesting, and zero mouse-tracking glow.
 */
export function AssetDeckView({
  items,
  selectedAssetId,
  selectedAssetIds,
  readOnly,
  onSelectAsset,
  onOpenAsset,
  onToggleCheck,
  onContextMenuAsset,
  footer,
}: StructuralAssetViewProps) {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  const containerRef = useRef<HTMLDivElement>(null)
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({})
  const checkedSet = new Set(selectedAssetIds)
  const anyChecked = selectedAssetIds.length > 0

  useEffect(() => {
    containerRef.current?.querySelectorAll('img').forEach((img) => {
      img.draggable = false
    })
  }, [items])

  return (
    <div ref={containerRef} data-testid="library-deck-view" className="min-h-0 flex-1 overflow-auto px-5 py-4 pb-24">
      <div className="@container">
        <div className="grid gap-4 @min-[540px]:grid-cols-2 @min-[810px]:grid-cols-3">
          {items.map((asset) => {
            const active = selectedAssetId === asset.id
            const checked = checkedSet.has(asset.id)
            const kind = resolveAssetMediaKind(asset)
            const isVisual = kind === 'image' || kind === 'video'
            const thumbUrl = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
            const stageColor = getStageColor(asset.stage)
            const stageKey = `stage.${asset.stage || 'spark'}` as const
            const tags = (asset.tags ?? [])
              .filter((tg) => tg.ns !== 'lang')
              .map(formatTagLabel)
              .slice(0, 3)
            const palette = (asset.blob?.palette ?? []).slice(0, 4)
            const snippet = asset.summary || asset.note || asset.excerpt || ''
            const dims =
              asset.blob?.width && asset.blob?.height
                ? `${asset.blob.width}×${asset.blob.height}`
                : null

            return (
              <div
                key={asset.id}
                data-testid={`deck-card-${asset.id}`}
                draggable={!readOnly}
                onDragStart={(e) => {
                  if (readOnly) {
                    e.preventDefault()
                    return
                  }
                  const draggedIds = resolveDraggedAssetIds(selectedAssetIds, asset.id)
                  writeAssetDragPayload(e.dataTransfer, draggedIds, asset.id)
                }}
                onDragEnd={() => markInternalDragEnd()}
                onClick={() => onSelectAsset(asset)}
                onDoubleClick={() => onOpenAsset(asset)}
                onContextMenu={(e) => onContextMenuAsset(e, asset)}
                className={`weft-deck-card at-card at-card-link at-press group relative flex min-h-[240px] cursor-pointer flex-col overflow-hidden ${
                  active
                    ? 'outline-2 outline-offset-1 outline-[var(--signal)]'
                    : checked
                      ? 'outline-2 outline-offset-1 outline-[var(--ink)]'
                      : ''
                }`}
              >
                <button
                  type="button"
                  aria-label={lct('library.selectAssetAria', { title: asset.title || asset.id })}
                  onClick={(e) => {
                    e.stopPropagation()
                    onToggleCheck(asset.id)
                  }}
                  className={`absolute ${
                    isVisual ? 'left-2.5 top-2.5' : 'bottom-2.5 right-2.5'
                  } z-20 flex h-4.5 w-4.5 cursor-pointer items-center justify-center rounded-[5px] border border-[var(--line-control)] transition-opacity duration-[var(--dur-micro)] ${
                    checked
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)] opacity-100'
                      : anyChecked
                        ? 'bg-[var(--bg-surface)]/95 opacity-90'
                        : 'bg-[var(--bg-surface)]/95 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                  }`}
                >
                  {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </button>

                {isVisual ? (
                  <>
                    <div className="at-mat w-full shrink-0">
                      <div data-mat-window="" className="relative aspect-[16/10] overflow-hidden bg-[var(--bg-well)]">
                        {failedThumbs[asset.id] ? (
                          <div className="flex h-full w-full items-center justify-center text-[var(--ink-3)]">
                            {kind === 'video' ? <Film className="h-6 w-6 opacity-65" /> : <ImageIcon className="h-6 w-6 opacity-65" />}
                          </div>
                        ) : (
                          <img
                            src={thumbUrl}
                            alt={asset.title || asset.id}
                            loading="lazy"
                            onError={() => setFailedThumbs((prev) => ({ ...prev, [asset.id]: true }))}
                            className="h-full w-full object-cover"
                          />
                        )}
                        {kind === 'video' && (
                          <span
                            aria-hidden="true"
                            className="absolute bottom-2 left-2 flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-white"
                          >
                            <svg viewBox="0 0 12 12" className="h-3 w-3 fill-current">
                              <path d="M3.5 2.2v7.6L10 6z" />
                            </svg>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-2 px-4 pb-3.5 pt-2.5">
                      <div className="space-y-1">
                        <div className="line-clamp-2 text-[13.5px] font-medium leading-snug text-[var(--ink)]">
                          {asset.title || asset.id}
                        </div>
                        {snippet && (
                          <p className="line-clamp-2 text-[11.5px] leading-relaxed text-[var(--ink-2)]">
                            {snippet}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[var(--ink-3)]">
                        <div className="flex min-w-0 items-center gap-1.5 truncate">
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: stageColor }}
                          />
                          <span className="shrink-0 text-[var(--ink-2)]">{t(stageKey)}</span>
                          {dims && <span className="shrink-0 font-mono text-[10.5px] tabular-nums">· {dims}</span>}
                          {tags.length > 0 && (
                            <span className="truncate">· {tags.map((tg) => `#${tg}`).join(' · ')}</span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {palette.length > 0 && (
                            <span aria-hidden="true" className="flex items-center gap-1">
                              {palette.map((hex, i) => (
                                <span
                                  key={`${hex}-${i}`}
                                  className="h-2.5 w-2.5 rounded-full"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </span>
                          )}
                          {asset.rating > 0 && (
                            <span className="inline-flex items-center gap-0.5 font-mono text-[11px] tabular-nums text-[var(--star)]">
                              <Star className="h-3 w-3 fill-current" />
                              {asset.rating}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="relative min-h-[240px] w-full flex-1 overflow-hidden">
                    <div className="absolute inset-0">
                      <AssetCardPreview asset={asset} cardScale="lg" density="hero" frameless={false} />
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      {footer && <div className="mt-6 flex justify-center">{footer}</div>}
    </div>
  )
}
