import { useEffect, useMemo, useRef } from 'react'
import { Check, Star } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import type { LibraryViewMode } from '../../state/ui'
import { AssetTile } from './AssetTile'
import { resolveAssetMediaKind } from './media/mediaKind'
import { useVirtualGrid } from './useVirtualGrid'

interface VirtualAssetGridProps {
  items: AssetDTO[]
  viewMode: LibraryViewMode
  selectedAssetId: string | null
  selectedAssetIds: string[]
  onSelectAsset: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (assetId: string) => void
  onColumnsChange?: (columns: number) => void
}

function tileAspectRatio(asset: AssetDTO): number {
  const kind = resolveAssetMediaKind(asset)
  if (kind === 'image' || kind === 'video') {
    const w = asset.blob?.width
    const h = asset.blob?.height
    if (w && h && w > 0 && h > 0) {
      return Math.max(0.75, Math.min(2.1, w / h))
    }
    return 1.35
  }
  return 1.28
}

export function VirtualAssetGrid({
  items,
  viewMode,
  selectedAssetId,
  selectedAssetIds,
  onSelectAsset,
  onOpenAsset,
  onToggleCheck,
  onColumnsChange,
}: VirtualAssetGridProps) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement>(null)
  const checkedSet = useMemo(() => new Set(selectedAssetIds), [selectedAssetIds])
  const anyChecked = selectedAssetIds.length > 0

  const isList = viewMode === 'list'
  const rowHeight = isList ? 48 : viewMode === 'justified' ? 204 : 196
  const gap = isList ? 0 : 12

  const win = useVirtualGrid({
    containerRef: scrollRef,
    totalCount: items.length,
    rowHeight,
    minColWidth: viewMode === 'justified' ? 236 : 216,
    gap,
    fixedColumns: isList ? 1 : undefined,
  })

  useEffect(() => {
    onColumnsChange?.(win.columns)
  }, [onColumnsChange, win.columns])

  useEffect(() => {
    if (!selectedAssetId) return
    const el = scrollRef.current
    if (!el) return
    const idx = items.findIndex((a) => a.id === selectedAssetId)
    if (idx < 0) return
    const row = Math.floor(idx / Math.max(1, win.columns))
    const stride = rowHeight + gap
    const rowTop = row * stride
    const rowBottom = rowTop + rowHeight
    if (rowTop < el.scrollTop) {
      el.scrollTop = Math.max(0, rowTop - 12)
    } else if (rowBottom > el.scrollTop + el.clientHeight - 24) {
      el.scrollTop = Math.max(0, rowBottom - el.clientHeight + 28)
    }
  }, [gap, items, rowHeight, selectedAssetId, win.columns])

  const visibleSlice = items.slice(win.startIndex, win.endIndex)

  const justifiedRows = useMemo(() => {
    if (viewMode !== 'justified') return []
    const rows: AssetDTO[][] = []
    for (let i = 0; i < visibleSlice.length; i += win.columns) {
      rows.push(visibleSlice.slice(i, i + win.columns))
    }
    return rows
  }, [viewMode, visibleSlice, win.columns])

  return (
    <div
      ref={scrollRef}
      data-testid="library-virtual-canvas"
      className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
    >
      {isList ? (
        <div className="min-w-0 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
          <div className="grid grid-cols-[28px_36px_minmax(0,2fr)_minmax(0,1.2fr)_84px_76px_76px] items-center gap-2 border-b border-[var(--line)] bg-[var(--bg-rail)] px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
            <span />
            <span />
            <span>Title</span>
            <span>{t('inspector.tags')}</span>
            <span>{t('inspector.stage')}</span>
            <span>Rating</span>
            <span>{t('inspector.source')}</span>
          </div>
          <div style={{ height: win.totalHeight, position: 'relative' }}>
            <div style={{ transform: `translateY(${win.offsetTop}px)` }}>
              {visibleSlice.map((asset) => {
                const isSelected = asset.id === selectedAssetId
                const isChecked = checkedSet.has(asset.id)
                const kind = resolveAssetMediaKind(asset)
                return (
                  <div
                    key={asset.id}
                    data-asset-tile="true"
                    data-testid={`asset-row-${asset.id}`}
                    onClick={() => onSelectAsset(asset)}
                    onDoubleClick={() => onOpenAsset(asset)}
                    style={{ height: 48 }}
                    className={`grid grid-cols-[28px_36px_minmax(0,2fr)_minmax(0,1.2fr)_84px_76px_76px] items-center gap-2 border-b border-[var(--line)] px-3 text-xs transition-colors cursor-pointer ${
                      isSelected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      aria-label={`Select ${asset.title || asset.id}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleCheck(asset.id)
                      }}
                      className={`flex h-4 w-4 items-center justify-center rounded-[4px] border cursor-pointer ${
                        isChecked
                          ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
                          : 'border-[var(--line-strong)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      {isChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </button>
                    <div className="h-7 w-7 overflow-hidden rounded-[4px] border border-[var(--line)] bg-[var(--bg-rail)]">
                      {kind === 'image' || kind === 'video' ? (
                        <img
                          src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
                          alt={asset.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center font-mono text-[9px] uppercase text-[var(--ink-3)]">
                          {kind.slice(0, 3)}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[var(--ink)]">
                        {asset.title || asset.id}
                      </div>
                      {(asset.summary || asset.excerpt) && (
                        <div className="truncate text-[11px] text-[var(--ink-3)]">
                          {asset.summary || asset.excerpt}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 overflow-hidden text-[11px] text-[var(--ink-2)]">
                      {(asset.tags ?? []).slice(0, 2).map((tg) => (
                        <span
                          key={`${tg.ns}:${tg.value}`}
                          className="truncate rounded-[4px] bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px]"
                        >
                          #{formatTagLabel(tg)}
                        </span>
                      ))}
                    </div>
                    <span className="truncate text-[11px] text-[var(--ink-2)]">
                      {t(`stage.${asset.stage}` as const)}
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
                    <span className="truncate font-mono text-[10px] text-[var(--ink-3)]">
                      {asset.source_type}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      ) : viewMode === 'justified' ? (
        <div style={{ height: win.totalHeight, position: 'relative' }}>
          <div
            style={{ transform: `translateY(${win.offsetTop}px)` }}
            className="flex flex-col gap-3"
          >
            {justifiedRows.map((row, rIdx) => (
              <div key={win.startRow + rIdx} className="flex gap-3" style={{ height: rowHeight }}>
                {row.map((asset) => (
                  <div
                    key={asset.id}
                    style={{ flex: `${tileAspectRatio(asset)} 1 0%`, minWidth: 0 }}
                  >
                    <AssetTile
                      asset={asset}
                      active={asset.id === selectedAssetId}
                      checked={checkedSet.has(asset.id)}
                      anyChecked={anyChecked}
                      height={rowHeight}
                      onSelect={() => onSelectAsset(asset)}
                      onOpen={() => onOpenAsset(asset)}
                      onToggleCheck={(e) => {
                        e.stopPropagation()
                        onToggleCheck(asset.id)
                      }}
                    />
                  </div>
                ))}
                {row.length < win.columns && <div style={{ flex: win.columns - row.length }} />}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div style={{ height: win.totalHeight, position: 'relative' }}>
          <div
            style={{
              transform: `translateY(${win.offsetTop}px)`,
              gridTemplateColumns: `repeat(${win.columns}, minmax(0, 1fr))`,
            }}
            className="grid gap-3"
          >
            {visibleSlice.map((asset) => (
              <AssetTile
                key={asset.id}
                asset={asset}
                active={asset.id === selectedAssetId}
                checked={checkedSet.has(asset.id)}
                anyChecked={anyChecked}
                height={rowHeight}
                onSelect={() => onSelectAsset(asset)}
                onOpen={() => onOpenAsset(asset)}
                onToggleCheck={(e) => {
                  e.stopPropagation()
                  onToggleCheck(asset.id)
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
