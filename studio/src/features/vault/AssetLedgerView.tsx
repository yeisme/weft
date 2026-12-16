import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Film, FileText, Globe, Image as ImageIcon, Music, Star } from 'lucide-react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { Badge } from '../../components/ui/Badge'
import { useI18nStore } from '../../i18n'
import { markInternalDragEnd, resolveDraggedAssetIds, writeAssetDragPayload } from './dragPayload'

type SortKey = 'updated' | 'title' | 'size' | 'rating'

export interface StructuralAssetViewProps {
  items: AssetDTO[]
  selectedAssetId: string | null
  selectedAssetIds: string[]
  readOnly: boolean
  onSelectAsset: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onQuickRate: (asset: AssetDTO, rating: number) => void
  onAdvanceStage: (asset: AssetDTO, nextStage: AssetStage) => void
  onContextMenuAsset: (e: React.MouseEvent, asset: AssetDTO) => void
  footer?: React.ReactNode
}

function formatBytes(n?: number): string {
  if (!n || n <= 0) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function mediaSpecLabel(a: AssetDTO): string {
  const kind = a.blob?.media_kind || (a.source_url ? 'url' : 'note')
  const parts: string[] = []
  if (a.blob?.width && a.blob?.height) parts.push(`${a.blob.width}×${a.blob.height}`)
  if (a.blob?.mime) parts.push(a.blob.mime.split('/')[1]?.toUpperCase() || a.blob.mime)
  else parts.push(kind.toUpperCase())
  if (a.blob?.size) parts.push(formatBytes(a.blob.size))
  else if ((a.note || a.excerpt || '').length > 0) parts.push(`${(a.note || a.excerpt || '').length} ch`)
  return parts.join(' · ')
}

function MediaKindIcon({ kind }: { kind?: string }) {
  switch (kind) {
    case 'image':
      return <ImageIcon className="h-3.5 w-3.5 text-[var(--signal)]" />
    case 'audio':
      return <Music className="h-3.5 w-3.5 text-[var(--ok)]" />
    case 'video':
      return <Film className="h-3.5 w-3.5 text-[var(--star)]" />
    case 'url':
      return <Globe className="h-3.5 w-3.5 text-[var(--ink-2)]" />
    default:
      return <FileText className="h-3.5 w-3.5 text-[var(--ink-2)]" />
  }
}

function SortIcon({ col, sortKey, sortDir }: { col: SortKey; sortKey: SortKey; sortDir: 'asc' | 'desc' }) {
  if (sortKey !== col) return null
  return sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
}

export function AssetLedgerView({
  items,
  selectedAssetId,
  selectedAssetIds,
  readOnly,
  onSelectAsset,
  onOpenAsset,
  onToggleCheck,
  onQuickRate,
  onContextMenuAsset,
  footer,
}: StructuralAssetViewProps) {
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const [sortKey, setSortKey] = useState<SortKey>('updated')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir(key === 'title' ? 'asc' : 'desc')
    }
  }

  const sorted = useMemo(() => {
    const list = [...items]
    const mul = sortDir === 'asc' ? 1 : -1
    list.sort((a, b) => {
      switch (sortKey) {
        case 'title':
          return mul * (a.title || a.id).localeCompare(b.title || b.id)
        case 'size':
          return mul * ((a.blob?.size ?? 0) - (b.blob?.size ?? 0))
        case 'rating':
          return mul * ((a.rating ?? 0) - (b.rating ?? 0))
        default:
          return mul * (a.updated_at || a.created_at || '').localeCompare(b.updated_at || b.created_at || '')
      }
    })
    return list
  }, [items, sortKey, sortDir])

  return (
    <div data-testid="library-ledger-view" className="min-h-0 flex-1 overflow-auto px-5 py-3">
      <div className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--line)] bg-[var(--bg-well)] text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
              <th className="w-9 px-3 py-2" />
              <th className="px-3 py-2">
                <button type="button" onClick={() => toggleSort('title')} className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer">
                  <span>{zh ? '资产 / 媒体' : 'Asset / Media'}</span>
                  <SortIcon col="title" sortKey={sortKey} sortDir={sortDir} />
                </button>
              </th>
              <th className="px-3 py-2">
                <button type="button" onClick={() => toggleSort('size')} className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer">
                  <span>{zh ? '媒体规格' : 'Media Spec'}</span>
                  <SortIcon col="size" sortKey={sortKey} sortDir={sortDir} />
                </button>
              </th>
              <th className="px-3 py-2">{zh ? '阶段' : 'Stage'}</th>
              <th className="px-3 py-2">
                <button type="button" onClick={() => toggleSort('rating')} className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer">
                  <span>{zh ? '评分' : 'Rating'}</span>
                  <SortIcon col="rating" sortKey={sortKey} sortDir={sortDir} />
                </button>
              </th>
              <th className="hidden px-3 py-2 md:table-cell">{zh ? '标签' : 'Tags'}</th>
              <th className="px-3 py-2 text-right">
                <button type="button" onClick={() => toggleSort('updated')} className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer">
                  <span>{zh ? '更新时间' : 'Updated'}</span>
                  <SortIcon col="updated" sortKey={sortKey} sortDir={sortDir} />
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {sorted.map((asset) => {
              const checked = selectedAssetIds.includes(asset.id)
              const active = selectedAssetId === asset.id
              const isImg = asset.blob?.media_kind === 'image'
              const tags = (asset.tags ?? []).map((t) => (typeof t === 'string' ? t : t.value)).filter(Boolean)
              return (
                <tr
                  key={asset.id}
                  data-testid={`ledger-row-${asset.id}`}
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
                  className={`transition-colors cursor-pointer ${
                    active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-label={`Select ${asset.title || asset.id}`}
                      onClick={() => onToggleCheck(asset.id)}
                      className={`flex h-4 w-4 items-center justify-center rounded-[4px] border cursor-pointer ${
                        checked ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]' : 'border-[var(--line-strong)] bg-[var(--bg-canvas)]'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </button>
                  </td>
                  <td className="max-w-[280px] px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      {isImg ? (
                        <img
                          src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          className="h-8 w-8 shrink-0 rounded-[6px] border border-[var(--line)] object-cover"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-well)]">
                          <MediaKindIcon kind={asset.blob?.media_kind || (asset.source_url ? 'url' : 'note')} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--ink)]">{asset.title || asset.id}</div>
                        <div className="truncate font-mono text-[10px] text-[var(--ink-3)]">
                          {asset.source_url || asset.id}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-[var(--ink-2)]">
                    {mediaSpecLabel(asset)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <Badge tone={asset.stage === 'realized' || asset.stage === 'monetized' ? 'ok' : asset.stage === 'curated' ? 'star' : 'neutral'}>
                      {asset.stage || 'spark'}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          disabled={readOnly}
                          aria-label={`Rate ${n}`}
                          onClick={() => onQuickRate(asset, asset.rating === n ? 0 : n)}
                          className={`p-0.5 cursor-pointer ${n <= (asset.rating ?? 0) ? 'text-[var(--star)]' : 'text-[var(--line-strong)] hover:text-[var(--ink-3)]'}`}
                        >
                          <Star className={`h-3 w-3 ${n <= (asset.rating ?? 0) ? 'fill-current' : ''}`} />
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="hidden max-w-[200px] px-3 py-2 md:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]">
                          #{tag}
                        </span>
                      ))}
                      {tags.length > 3 && <span className="text-[10px] text-[var(--ink-3)]">+{tags.length - 3}</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-[10.5px] tabular-nums text-[var(--ink-3)]">
                    {(asset.updated_at || asset.created_at || '').slice(0, 10)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {footer && <div className="mt-4 flex justify-center">{footer}</div>}
    </div>
  )
}
