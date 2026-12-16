import { useMemo } from 'react'
import { ArrowRight, Clock, FileText, Image as ImageIcon, Music, Star } from 'lucide-react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { Badge } from '../../components/ui/Badge'
import { useI18nStore } from '../../i18n'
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
  footer,
}: StructuralAssetViewProps) {
  const locale = useI18nStore((s) => s.locale)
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
    <div data-testid="library-timeline-view" className="min-h-0 flex-1 overflow-auto px-5 py-4">
      <div className="mx-auto max-w-4xl space-y-6">
        {grouped.map((group) => (
          <section key={group.key} className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
              <Clock className="h-3.5 w-3.5 text-[var(--signal)]" />
              <span>{group.label}</span>
              <Badge tone="neutral">{group.assets.length}</Badge>
            </div>
            <div className="relative space-y-2 border-l-2 border-[var(--line)] pl-4">
              {group.assets.map((asset) => {
                const active = selectedAssetId === asset.id
                const isImg = asset.blob?.media_kind === 'image'
                const isAudio = asset.blob?.media_kind === 'audio'
                const nextStage: AssetStage | '' =
                  asset.stage === 'spark' ? 'curated' : asset.stage === 'curated' ? 'building' : asset.stage === 'building' ? 'realized' : ''
                return (
                  <div
                    key={asset.id}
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
                    className={`group flex items-center gap-3 rounded-[12px] border p-2.5 transition-all duration-[var(--dur-micro)] cursor-pointer ${
                      active
                        ? 'border-[var(--line-strong)] bg-[var(--bg-active)]'
                        : 'border-[var(--line)] bg-[var(--bg-surface)] hover:-translate-y-0.5 hover:border-[var(--line-strong)] motion-reduce:hover:translate-y-0'
                    }`}
                  >
                    {isImg ? (
                      <img
                        src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        className="h-14 w-20 shrink-0 rounded-[8px] border border-[var(--line)] object-cover"
                      />
                    ) : (
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg-well)]">
                        {isAudio ? (
                          <Music className="h-5 w-5 text-[var(--ok)]" />
                        ) : asset.blob?.media_kind === 'image' ? (
                          <ImageIcon className="h-5 w-5 text-[var(--signal)]" />
                        ) : (
                          <FileText className="h-5 w-5 text-[var(--ink-2)]" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-semibold text-[var(--ink)]">
                          {asset.title || asset.id}
                        </span>
                        <Badge tone={asset.stage === 'realized' || asset.stage === 'monetized' ? 'ok' : asset.stage === 'curated' ? 'star' : 'neutral'}>
                          {asset.stage || 'spark'}
                        </Badge>
                        {asset.rating > 0 && (
                          <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-[var(--star)]">
                            <Star className="h-2.5 w-2.5 fill-current" />
                            {asset.rating}
                          </span>
                        )}
                      </div>
                      <p className="line-clamp-1 text-[11px] text-[var(--ink-2)]">
                        {asset.note || asset.excerpt || asset.summary || asset.source_url || asset.blob?.mime || ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                        {(asset.created_at || '').slice(0, 10)}
                      </span>
                      {!readOnly && nextStage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onAdvanceStage(asset, nextStage)
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] opacity-0 transition-opacity hover:text-[var(--ink)] group-hover:opacity-100 cursor-pointer"
                        >
                          <span>{nextStage}</span>
                          <ArrowRight className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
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
