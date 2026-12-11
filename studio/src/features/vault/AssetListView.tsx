import type { MouseEvent as ReactMouseEvent } from 'react'
import { Check, Star } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { getStageColor } from '../../design/stageColors'
import { resolveAssetMediaKind } from './media/mediaKind'

const GRID_COLS = 'grid-cols-[28px_40px_minmax(0,2fr)_minmax(0,1.2fr)_88px_72px_88px]'
const ROW_HEIGHT = 52

interface AssetListViewProps {
  items: AssetDTO[]
  totalHeight: number
  offsetTop: number
  selectedAssetId: string | null
  selectedAssetIds: readonly string[]
  onSelectAsset: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (assetId: string) => void
  onContextMenuAsset?: (e: ReactMouseEvent, asset: AssetDTO) => void
}

/** Table view of the library: one 52px virtualised row per asset, header kept outside the scroller. */
export function AssetListView({
  items,
  totalHeight,
  offsetTop,
  selectedAssetId,
  selectedAssetIds,
  onSelectAsset,
  onOpenAsset,
  onToggleCheck,
  onContextMenuAsset,
}: AssetListViewProps) {
  const { t } = useI18n()
  const { locale, lct } = useLibraryCraftT()
  const checkedSet = new Set(selectedAssetIds)

  return (
    <div style={{ height: totalHeight, position: 'relative' }}>
      <div style={{ transform: `translateY(${offsetTop}px)` }}>
        {items.map((asset) => {
          const isSelected = asset.id === selectedAssetId
          const isChecked = checkedSet.has(asset.id)
          const kind = resolveAssetMediaKind(asset)
          const lang = (asset.language ?? '').toLowerCase()
          const isCode = kind === 'document' && Boolean(lang) && lang !== 'markdown' && lang !== 'md' && lang !== 'text'
          const srcKey = `source.${asset.source_type}` as 'source.local'
          const localizedSource = t(srcKey) !== srcKey ? t(srcKey) : asset.source_type
          return (
            <div
              key={asset.id}
              data-asset-tile="true"
              data-testid={`asset-row-${asset.id}`}
              onClick={() => onSelectAsset(asset)}
              onDoubleClick={() => onOpenAsset(asset)}
              onContextMenu={(e) => onContextMenuAsset?.(e, asset)}
              style={{ height: ROW_HEIGHT }}
              className={`${GRID_COLS} grid items-center gap-2 border-b border-[var(--line)] px-3.5 text-xs transition-colors cursor-pointer ${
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
                className={`flex h-4 w-4 cursor-pointer items-center justify-center rounded-[5px] border ${
                  isChecked
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
                    : 'border-[var(--line-control)] bg-[var(--bg-surface)]'
                }`}
              >
                {isChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </button>
              <div className="h-8 w-8 overflow-hidden rounded-[8px] bg-[var(--bg-well)]">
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
                <div className="truncate font-medium text-[var(--ink)]">{asset.title || asset.id}</div>
                {(asset.summary || asset.excerpt) && (
                  <div className="truncate text-[11px] text-[var(--ink-3)]">{asset.summary || asset.excerpt}</div>
                )}
              </div>
              <div className="flex items-center gap-1 overflow-hidden text-[11px] text-[var(--ink-2)]">
                {(asset.tags ?? []).slice(0, 2).map((tg) => (
                  <span
                    key={`${tg.ns}:${tg.value}`}
                    className="truncate rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px]"
                  >
                    #{formatTagLabel(tg)}
                  </span>
                ))}
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-2)]">
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: getStageColor(asset.stage) }} />
                <span className="truncate">{t(`stage.${asset.stage}` as const)}</span>
              </span>
              <span className="inline-flex items-center gap-0.5 text-[11px] tabular-nums text-[var(--star)]">
                {asset.rating > 0 ? (
                  <>
                    <Star className="h-3 w-3 fill-current" />
                    {asset.rating}
                  </>
                ) : (
                  <span className="text-[var(--ink-3)]">—</span>
                )}
              </span>
              <span className="truncate text-[11px] text-[var(--ink-3)]">{localizedSource}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function AssetListHeader() {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  return (
    <div className={`${GRID_COLS} grid items-center gap-2 border-b border-[var(--line)] bg-[var(--bg-rail)]/80 px-3.5 py-2 text-[10.5px] font-medium text-[var(--ink-3)]`}>
      <span />
      <span />
      <span>{lct('list.colTitle')}</span>
      <span>{t('inspector.tags')}</span>
      <span>{t('inspector.stage')}</span>
      <span>{lct('list.colRating')}</span>
      <span>{t('inspector.source')}</span>
    </div>
  )
}
