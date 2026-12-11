import { useEffect, useMemo, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useIsMobile } from '../../app/useIsMobile'
import {
  tileSizeToCardScale,
  useLibraryZoomStore,
} from '../../state/libraryZoom'
import type { LibraryViewMode } from '../../state/ui'
import { AssetListHeader, AssetListView } from './AssetListView'
import { AssetTile } from './AssetTile'
import { computeAdaptiveMetrics, isEditableTarget, tileAspectRatio } from './gridMetrics'
import { useVirtualGrid } from './useVirtualGrid'

interface VirtualAssetGridProps {
  items: AssetDTO[]
  viewMode: LibraryViewMode
  selectedAssetId: string | null
  selectedAssetIds: string[]
  readOnly?: boolean
  frameless?: boolean
  onSelectAsset: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (assetId: string) => void
  onQuickRate?: (asset: AssetDTO, rating: number) => void
  onAdvanceStage?: (asset: AssetDTO, nextStage: AssetStage) => void
  onContextMenuAsset?: (e: ReactMouseEvent, asset: AssetDTO) => void
  onColumnsChange?: (columns: number) => void
  footer?: ReactNode
}

export function VirtualAssetGrid({
  items,
  viewMode,
  selectedAssetId,
  selectedAssetIds,
  readOnly = false,
  frameless = false,
  onSelectAsset,
  onOpenAsset,
  onToggleCheck,
  onQuickRate,
  onAdvanceStage,
  onContextMenuAsset,
  onColumnsChange,
  footer,
}: VirtualAssetGridProps) {
  const isMobile = useIsMobile()
  const rawTileSizePx = useLibraryZoomStore((s) => s.tileSizePx)
  const tileSizePx = isMobile ? Math.min(rawTileSizePx, 176) : rawTileSizePx
  const stepZoom = useLibraryZoomStore((s) => s.stepZoom)

  const scrollRef = useRef<HTMLDivElement>(null)
  const checkedSet = useMemo(() => new Set(selectedAssetIds), [selectedAssetIds])
  const anyChecked = selectedAssetIds.length > 0
  // The stack a checked tile drags along (#15): every selected tile, in grid order.
  const dragSelection = useMemo(() => items.filter((a) => checkedSet.has(a.id)), [items, checkedSet])

  const isList = viewMode === 'list'
  const effectiveViewMode: LibraryViewMode = isMobile && !isList ? 'grid' : viewMode
  const { density, gap, rowHeight, minColWidth } = useMemo(
    () => computeAdaptiveMetrics(tileSizePx, effectiveViewMode),
    [tileSizePx, effectiveViewMode],
  )
  const cardScale = tileSizeToCardScale(tileSizePx)

  const win = useVirtualGrid({
    containerRef: scrollRef,
    totalCount: items.length,
    rowHeight,
    minColWidth,
    gap,
    fixedColumns: isList ? 1 : isMobile ? 2 : undefined,
  })

  useEffect(() => {
    onColumnsChange?.(win.columns)
  }, [onColumnsChange, win.columns])

  // Apple Photos continuous Ctrl/⌘+Wheel & ⌘+/⌘- zoom on the gallery canvas
  useEffect(() => {
    if (isList) return
    const el = scrollRef.current
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      stepZoom(e.deltaY < 0 ? 18 : -18)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if ((!e.metaKey && !e.ctrlKey) || e.altKey || isEditableTarget(e.target)) return
      if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        stepZoom(24)
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault()
        stepZoom(-24)
      }
    }
    el?.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      el?.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isList, stepZoom])

  // Keep the keyboard-selected row inside the viewport.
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
      el.scrollTop = Math.max(0, rowTop - 16)
    } else if (rowBottom > el.scrollTop + el.clientHeight - 96) {
      el.scrollTop = Math.max(0, rowBottom - el.clientHeight + 104)
    }
  }, [gap, items, rowHeight, selectedAssetId, win.columns])

  const visibleSlice = items.slice(win.startIndex, win.endIndex)

  const renderTile = (asset: AssetDTO) => (
    <AssetTile
      key={asset.id}
      asset={asset}
      active={asset.id === selectedAssetId}
      checked={checkedSet.has(asset.id)}
      anyChecked={anyChecked}
      readOnly={readOnly}
      cardScale={cardScale}
      density={density}
      frameless={frameless}
      height={rowHeight}
      dragSelection={checkedSet.has(asset.id) ? dragSelection : undefined}
      onSelect={() => onSelectAsset(asset)}
      onOpen={() => onOpenAsset(asset)}
      onToggleCheck={(e) => {
        e.stopPropagation()
        onToggleCheck(asset.id)
      }}
      onQuickRate={onQuickRate}
      onAdvanceStage={onAdvanceStage}
      onContextMenu={onContextMenuAsset}
    />
  )

  return (
    <div
      ref={scrollRef}
      data-testid="library-virtual-canvas"
      data-card-scale={cardScale}
      data-tile-size={tileSizePx}
      data-tile-density={density}
      className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-24"
    >
      {isList ? (
        <div className="min-w-0 overflow-hidden rounded-[14px] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]">
          <AssetListHeader />
          <AssetListView
            items={visibleSlice}
            totalHeight={win.totalHeight}
            offsetTop={win.offsetTop}
            selectedAssetId={selectedAssetId}
            selectedAssetIds={selectedAssetIds}
            onSelectAsset={onSelectAsset}
            onOpenAsset={onOpenAsset}
            onToggleCheck={onToggleCheck}
            onContextMenuAsset={onContextMenuAsset}
          />
        </div>
      ) : effectiveViewMode === 'justified' ? (
        <div style={{ height: win.totalHeight, position: 'relative' }}>
          <div style={{ transform: `translateY(${win.offsetTop}px)`, gap }} className="flex flex-col">
            {chunk(visibleSlice, win.columns).map((row, rIdx) => (
              <div key={win.startRow + rIdx} className="flex" style={{ height: rowHeight, gap }}>
                {row.map((asset) => (
                  <div key={asset.id} style={{ flex: `${tileAspectRatio(asset)} 1 0%`, minWidth: 0 }}>
                    {renderTile(asset)}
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
              gap,
            }}
            className="grid"
          >
            {visibleSlice.map(renderTile)}
          </div>
        </div>
      )}

      {footer && <div className="mt-5 flex justify-center">{footer}</div>}
    </div>
  )
}

function chunk<T>(list: readonly T[], size: number): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size))
  return rows
}
