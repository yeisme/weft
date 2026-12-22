import type { MouseEvent as ReactMouseEvent } from 'react'
import { Check, Columns2, Eye, Star } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { Tooltip } from '../../components/ui/Tooltip'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useUIStore } from '../../state/ui'
import { resolveAssetMediaKind } from './media/mediaKind'

const GRID_COLS = 'grid-cols-[24px_34px_minmax(0,1fr)_96px_54px_108px]'
const ROW_HEIGHT = 52

interface AssetListViewProps {
  items: AssetDTO[]
  totalHeight: number
  offsetTop: number
  selectedAssetId: string | null
  selectedAssetIds: readonly string[]
  readOnly?: boolean
  onSelectAsset: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (assetId: string) => void
  onQuickRate?: (asset: AssetDTO, rating: number) => void
  onContextMenuAsset?: (e: ReactMouseEvent, asset: AssetDTO) => void
}

/** Linear-style zero-chrome high-density list: micro hairlines, quiet inline metadata, hover quick-actions. */
export function AssetListView({
  items,
  totalHeight,
  offsetTop,
  selectedAssetId,
  selectedAssetIds,
  readOnly = false,
  onSelectAsset,
  onOpenAsset,
  onToggleCheck,
  onQuickRate,
  onContextMenuAsset,
}: AssetListViewProps) {
  const { locale, t } = useI18n()
  const { lct } = useLibraryCraftT()
  const zh = locale === 'zh-CN'
  const checkedSet = new Set(selectedAssetIds)
  const anyChecked = selectedAssetIds.length > 0

  return (
    <div className="at-card at-bound at-ledger" style={{ height: totalHeight, position: 'relative' }}>
      <div style={{ transform: `translateY(${offsetTop}px)` }}>
        {items.map((asset) => {
          const isSelected = asset.id === selectedAssetId
          const isChecked = checkedSet.has(asset.id)
          const kind = resolveAssetMediaKind(asset)
          const lang = (asset.language ?? '').toLowerCase()
          const isCode = kind === 'document' && Boolean(lang) && lang !== 'markdown' && lang !== 'md' && lang !== 'text'
          const srcKey = `source.${asset.source_type}` as 'source.local'
          const localizedSource = t(srcKey) !== srcKey ? t(srcKey) : asset.source_type
          const tags = (asset.tags ?? [])
            .filter((tg) => tg.ns !== 'lang')
            .slice(0, 3)
            .map((tg) => `#${formatTagLabel(tg)}`)
          const inlineMeta = [
            asset.summary || asset.excerpt,
            tags.join(' · '),
            localizedSource,
          ]
            .filter(Boolean)
            .join(' · ')
          const dateLabel = (asset.updated_at || asset.created_at || '').slice(0, 10)
          const isStarred = asset.rating >= 4

          return (
            <div
              key={asset.id}
              data-asset-tile="true"
              data-testid={`asset-row-${asset.id}`}
              onClick={() => onSelectAsset(asset)}
              onDoubleClick={() => onOpenAsset(asset)}
              onContextMenu={(e) => onContextMenuAsset?.(e, asset)}
              style={{ height: ROW_HEIGHT }}
              className={`${GRID_COLS} weft-entry group grid cursor-pointer items-center gap-3 border-b border-[var(--line)] px-2 text-xs transition-colors ${
                isSelected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              <button
                type="button"
                aria-label={lct('library.selectAssetAria', { title: asset.title || asset.id })}
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleCheck(asset.id)
                }}
                className={`flex h-4 w-4 cursor-pointer items-center justify-center rounded-[4px] border transition-opacity ${
                  isChecked
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)] opacity-100'
                    : anyChecked
                      ? 'border-[var(--line-control)] bg-transparent opacity-85'
                      : 'border-[var(--line-control)] bg-transparent opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                }`}
              >
                {isChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </button>

              <div className="h-8 w-8 overflow-hidden rounded-[6px] bg-[var(--bg-well)]">
                {kind === 'image' || kind === 'video' ? (
                  <img
                    src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
                    alt={asset.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center px-0.5 text-[9.5px] font-medium text-[var(--ink-2)]">
                    {localizeMediaBadge(locale, kind, isCode)}
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium text-[var(--ink)]">
                  {asset.title || asset.id}
                </div>
                {inlineMeta && (
                  <div className="truncate text-[11px] text-[var(--ink-3)]">{inlineMeta}</div>
                )}
              </div>

              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-2)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: getStageColor(asset.stage) }}
                />
                <span className="truncate">{t(`stage.${asset.stage || 'spark'}` as const)}</span>
              </span>

              <span className="inline-flex items-center gap-0.5 font-mono text-[11px] tabular-nums text-[var(--star)]">
                {asset.rating > 0 ? (
                  <>
                    <Star className="h-3 w-3 fill-current" />
                    {asset.rating}
                  </>
                ) : (
                  <span className="text-[var(--ink-3)]">—</span>
                )}
              </span>

              <div className="flex items-center justify-end" onClick={(e) => e.stopPropagation()}>
                <span className="truncate font-mono text-[11px] tabular-nums text-[var(--ink-3)] group-hover:hidden group-focus-within:hidden">
                  {dateLabel || localizedSource}
                </span>
                <div className="hidden items-center gap-0.5 group-hover:flex group-focus-within:flex">
                  {!readOnly && onQuickRate && (
                    <Tooltip label={isStarred ? (zh ? '取消星标' : 'Clear star') : (zh ? '快速标星' : 'Star asset')} side="top">
                      <button
                        type="button"
                        data-testid={`list-rate-${asset.id}`}
                        aria-label={isStarred ? (zh ? '取消星标' : 'Clear star') : (zh ? '快速标星' : 'Star asset')}
                        onClick={() => onQuickRate(asset, isStarred ? 0 : 5)}
                        className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] hover:bg-[var(--bg-active)] ${
                          isStarred ? 'text-[var(--star)]' : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Star className={`h-3.5 w-3.5 ${isStarred ? 'fill-current' : ''}`} />
                      </button>
                    </Tooltip>
                  )}
                  <Tooltip label={zh ? '快速查看' : 'Quick Look'} side="top">
                    <button
                      type="button"
                      data-testid={`list-preview-${asset.id}`}
                      aria-label={zh ? '快速查看' : 'Quick Look'}
                      onClick={() => onOpenAsset(asset)}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  {!readOnly && (
                    <Tooltip label={zh ? '素材对照' : 'Compare'} side="top">
                      <button
                        type="button"
                        data-testid={`list-compare-${asset.id}`}
                        aria-label={zh ? '素材对照' : 'Compare'}
                        onClick={() => useUIStore.getState().openAssetComparison([asset])}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)]"
                      >
                        <Columns2 className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function AssetListHeader() {
  const { locale, t } = useI18n()
  const { lct } = useLibraryCraftT()
  const zh = locale === 'zh-CN'
  return (
    <div className={`${GRID_COLS} grid items-center gap-3 border-b border-[var(--line)] px-2 py-2 text-[10.5px] font-medium text-[var(--ink-3)]`}>
      <span />
      <span />
      <span>{lct('list.colTitle')}</span>
      <span>{t('inspector.stage')}</span>
      <span>{lct('list.colRating')}</span>
      <span className="text-right">{zh ? '更新 / 操作' : 'Updated'}</span>
    </div>
  )
}
