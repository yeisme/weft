import { useMemo } from 'react'
import { ArrowRight, Clock, FileText, Film, Globe, Image as ImageIcon, Music, Star, Table2 } from 'lucide-react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { HoverDwellPreview } from '../../components/ui/HoverDwellPreview'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import type { StructuralAssetViewProps } from './AssetLedgerView'
import { markInternalDragEnd, resolveDraggedAssetIds, writeAssetDragPayload } from './dragPayload'

type TimeBucket = 'today' | 'week' | 'month' | 'earlier'

function bucketFor(iso?: string): TimeBucket {
  if (!iso) return 'earlier'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return 'earlier'
  const diffDays = (Date.now() - ts) / (1000 * 60 * 60 * 24)
  if (diffDays < 1) return 'today'
  if (diffDays < 7) return 'week'
  if (diffDays < 30) return 'month'
  return 'earlier'
}

export function AssetTimelineView({
  items,
  selectedAssetId,
  selectedAssetIds,
  readOnly,
  onSelectAsset,
  onOpenAsset,
  onAdvanceStage,
  onContextMenuAsset,
  onSwitchView,
  footer,
}: StructuralAssetViewProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'

  const grouped = useMemo(() => {
    const map: Record<TimeBucket, AssetDTO[]> = { today: [], week: [], month: [], earlier: [] }
    for (const a of items) {
      map[bucketFor(a.created_at || a.updated_at)].push(a)
    }
    const labels: Record<TimeBucket, string> = zh
      ? { today: '今天', week: '最近 7 天', month: '最近 30 天', earlier: '更早沉淀' }
      : { today: 'Today', week: 'This Week', month: 'This Month', earlier: 'Earlier' }
    return (['today', 'week', 'month', 'earlier'] as TimeBucket[])
      .filter((k) => map[k].length > 0)
      .map((k) => ({ key: k, label: labels[k], assets: map[k] }))
  }, [items, zh])

  return (
    <div data-testid="library-timeline-view" className="weft-timeline-surface at-paper min-h-0 flex-1 overflow-auto px-5 py-3 pb-24">
      {onSwitchView && (
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-3 text-xs">
            <button
              type="button"
              data-testid="ledger-subview-ledger"
              aria-pressed={false}
              onClick={() => onSwitchView('ledger')}
              className="inline-flex cursor-pointer items-center gap-1.5 border-b-2 border-transparent pb-1 text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>{zh ? '表格台账' : 'Table Ledger'}</span>
            </button>
            <button
              type="button"
              data-testid="ledger-subview-timeline"
              aria-pressed
              onClick={() => onSwitchView('timeline')}
              className="inline-flex cursor-pointer items-center gap-1.5 border-b-2 border-[var(--signal)] pb-1 font-semibold text-[var(--ink)]"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{zh ? '时间流' : 'Timeline'}</span>
            </button>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[var(--ink-3)]">
            {t('common.itemsCount', { count: items.length })}
          </span>
        </div>
      )}

      <div className="mx-auto max-w-4xl space-y-7">
        {grouped.map((group) => (
          <section key={group.key} className="space-y-2">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[12px] font-semibold tracking-tight text-[var(--ink)]">
                {group.label}
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-[var(--ink-3)]">
                {group.assets.length}
              </span>
              <span aria-hidden="true" className="h-px flex-1 bg-[var(--line)]" />
            </div>

            <div className="divide-y divide-[var(--line)] border-l border-[var(--line)] pl-4">
              {group.assets.map((asset) => {
                const active = selectedAssetId === asset.id
                const isImg = asset.blob?.media_kind === 'image'
                const isAudio = asset.blob?.media_kind === 'audio'
                const isVideo = asset.blob?.media_kind === 'video'
                const isWeb = Boolean(asset.source_url && (asset.source_type === 'web' || !asset.blob))
                const stageKey = `stage.${asset.stage || 'spark'}` as const
                const nextStage: AssetStage | '' =
                  asset.stage === 'spark'
                    ? 'curated'
                    : asset.stage === 'curated'
                      ? 'building'
                      : asset.stage === 'building'
                        ? 'realized'
                        : ''
                const tags = (asset.tags ?? [])
                  .filter((tg) => tg.ns !== 'lang')
                  .slice(0, 3)
                  .map((tg) => `#${formatTagLabel(tg)}`)
                const excerpt = asset.note || asset.excerpt || asset.summary || asset.source_url || ''

                return (
                  <HoverDwellPreview
                    key={asset.id}
                    asset={asset}
                    dwellMs={520}
                    ringTestId={`timeline-dwell-ring-${asset.id}`}
                    onOpenAsset={onOpenAsset}
                  >
                    {({ ring }) => (
                      <div
                        data-testid={`timeline-row-${asset.id}`}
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
                        className={`weft-entry group flex cursor-pointer items-center gap-3.5 rounded-[var(--radius-control,10px)] px-2.5 py-2.5 transition-colors ${
                          active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {isImg ? (
                          <img
                            src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
                            alt=""
                            loading="lazy"
                            draggable={false}
                            className="h-12 w-16 shrink-0 rounded-[8px] bg-[var(--bg-well)] object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bg-well)]">
                            {isAudio ? (
                              <Music className="h-4 w-4 text-[var(--ok)]" />
                            ) : isVideo ? (
                              <Film className="h-4 w-4 text-[var(--signal)]" />
                            ) : isWeb ? (
                              <Globe className="h-4 w-4 text-[var(--signal)]" />
                            ) : asset.blob?.media_kind === 'image' ? (
                              <ImageIcon className="h-4 w-4 text-[var(--signal)]" />
                            ) : (
                              <FileText className="h-4 w-4 text-[var(--ink-2)]" />
                            )}
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-[var(--ink)]">
                              {asset.title || asset.id}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--ink-2)]">
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: getStageColor(asset.stage) }}
                              />
                              <span>{t(stageKey)}</span>
                            </span>
                            {asset.rating > 0 && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[11px] tabular-nums text-[var(--star)]">
                                <Star className="h-3 w-3 fill-current" />
                                {asset.rating}
                              </span>
                            )}
                          </div>
                          <p className="line-clamp-1 text-[11.5px] text-[var(--ink-2)]">
                            {[excerpt, tags.join(' · ')].filter(Boolean).join(' · ')}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {ring}
                          <span className="font-mono text-[10.5px] tabular-nums text-[var(--ink-3)]">
                            {(asset.created_at || '').slice(0, 10)}
                          </span>
                          {!readOnly && nextStage && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                onAdvanceStage(asset, nextStage)
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-chip,6px)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-2)] opacity-0 transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--ink)] group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <span>{t(`stage.${nextStage}` as const)}</span>
                              <ArrowRight className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </HoverDwellPreview>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      {footer && <div className="mt-6 flex justify-center">{footer}</div>}
    </div>
  )
}
