import { useEffect, useMemo, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Check, Star } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useIsMobile } from '../../app/useIsMobile'
import { useI18n } from '../../i18n'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import {
  getTileDensity,
  tileSizeToCardScale,
  useLibraryZoomStore,
} from '../../state/libraryZoom'
import type { LibraryViewMode } from '../../state/ui'
import { AssetTile } from './AssetTile'
import { resolveAssetMediaKind } from './media/mediaKind'
import { useVirtualGrid } from './useVirtualGrid'

interface VirtualAssetGridProps {
  items: AssetDTO[]
  viewMode: LibraryViewMode
  selectedAssetId: string | null
  selectedAssetIds: string[]
  readOnly?: boolean
  onSelectAsset: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (assetId: string) => void
  onQuickRate?: (asset: AssetDTO, rating: number) => void
  onAdvanceStage?: (asset: AssetDTO, nextStage: AssetStage) => void
  onContextMenuAsset?: (e: ReactMouseEvent, asset: AssetDTO) => void
  onColumnsChange?: (columns: number) => void
  footer?: ReactNode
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

function computeAdaptiveMetrics(tileSizePx: number, viewMode: LibraryViewMode) {
  const density = getTileDensity(tileSizePx)
  if (viewMode === 'list') {
    return { density, gap: 0, rowHeight: 52, minColWidth: tileSizePx }
  }
  const gap = density === 'compact' ? 7 : density === 'hero' ? 16 : 12
  const minColWidth = viewMode === 'justified' ? Math.round(tileSizePx * 1.04) : tileSizePx
  const heightRatio =
    density === 'compact' ? 0.9 : density === 'hero' ? 0.84 : 0.92
  const rowHeight = Math.max(112, Math.round(tileSizePx * heightRatio))
  return { density, gap, rowHeight, minColWidth }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

export function VirtualAssetGrid({
  items,
  viewMode,
  selectedAssetId,
  selectedAssetIds,
  readOnly = false,
  onSelectAsset,
  onOpenAsset,
  onToggleCheck,
  onQuickRate,
  onAdvanceStage,
  onContextMenuAsset,
  onColumnsChange,
  footer,
}: VirtualAssetGridProps) {
  const { t } = useI18n()
  const isMobile = useIsMobile()
  const { locale, lct } = useLibraryCraftT()
  const rawTileSizePx = useLibraryZoomStore((s) => s.tileSizePx)
  const tileSizePx = isMobile ? Math.min(rawTileSizePx, 176) : rawTileSizePx
  const stepZoom = useLibraryZoomStore((s) => s.stepZoom)

  const scrollRef = useRef<HTMLDivElement>(null)
  const checkedSet = useMemo(() => new Set(selectedAssetIds), [selectedAssetIds])
  const anyChecked = selectedAssetIds.length > 0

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

  // Apple Photos continuous Ctrl/⌘+Wheel & ⌘+/⌘- zoom on gallery canvas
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
      data-card-scale={cardScale}
      data-tile-size={tileSizePx}
      data-tile-density={density}
      className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-24"
    >
      {isList ? (
        <div className="weft-card min-w-0 overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
          <div className="grid grid-cols-[28px_40px_minmax(0,2fr)_minmax(0,1.2fr)_88px_72px_88px] items-center gap-2 border-b border-[var(--line)] bg-[var(--bg-rail)]/80 px-3.5 py-2 text-[10.5px] font-medium text-[var(--ink-3)]">
            <span />
            <span />
            <span>{lct('list.colTitle')}</span>
            <span>{t('inspector.tags')}</span>
            <span>{t('inspector.stage')}</span>
            <span>{lct('list.colRating')}</span>
            <span>{t('inspector.source')}</span>
          </div>
          <div style={{ height: win.totalHeight, position: 'relative' }}>
            <div style={{ transform: `translateY(${win.offsetTop}px)` }}>
              {visibleSlice.map((asset) => {
                const isSelected = asset.id === selectedAssetId
                const isChecked = checkedSet.has(asset.id)
                const kind = resolveAssetMediaKind(asset)
                const isCode =
                  kind === 'document' &&
                  Boolean(asset.language) &&
                  asset.language !== 'markdown' &&
                  asset.language !== 'md' &&
                  asset.language !== 'text'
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
                    style={{ height: 52 }}
                    className={`grid grid-cols-[28px_40px_minmax(0,2fr)_minmax(0,1.2fr)_88px_72px_88px] items-center gap-2 border-b border-[var(--line)] px-3.5 text-xs transition-colors cursor-pointer ${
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
                      className={`flex h-4 w-4 items-center justify-center rounded-[5px] border cursor-pointer ${
                        isChecked
                          ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
                          : 'border-[var(--line-strong)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      {isChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </button>
                    <div className="h-8 w-8 overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-rail)]">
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
                          className="truncate rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px]"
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
                    <span className="truncate text-[11px] text-[var(--ink-3)]">
                      {localizedSource}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      ) : effectiveViewMode === 'justified' ? (
        <div style={{ height: win.totalHeight, position: 'relative' }}>
          <div
            style={{ transform: `translateY(${win.offsetTop}px)`, gap }}
            className="flex flex-col"
          >
            {justifiedRows.map((row, rIdx) => (
              <div
                key={win.startRow + rIdx}
                className="flex"
                style={{ height: rowHeight, gap }}
              >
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
                      readOnly={readOnly}
                      cardScale={cardScale}
                      density={density}
                      height={rowHeight}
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
            {visibleSlice.map((asset) => (
              <AssetTile
                key={asset.id}
                asset={asset}
                active={asset.id === selectedAssetId}
                checked={checkedSet.has(asset.id)}
                anyChecked={anyChecked}
                readOnly={readOnly}
                cardScale={cardScale}
                density={density}
                height={rowHeight}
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
            ))}
          </div>
        </div>
      )}

      {footer && <div className="mt-5 flex justify-center">{footer}</div>}
    </div>
  )
}
