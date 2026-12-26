import { useCallback, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import type { AssetDTO } from '../../../api/types.gen'
import { useIsMobile } from '../../../app/useIsMobile'
import { useLibraryZoomStore } from '../../../state/libraryZoom'
import { useUIStore } from '../../../state/ui'
import { isEditableTarget } from '../gridMetrics'
import { MarqueeSelectionLayer } from '../MarqueeSelectionLayer'
import { pickWith } from '../pickWith'
import { focusAssetTile } from '../useLibraryKeyboard'
import { extractTileAssetId, useMarqueeSelection } from '../useMarqueeSelection'
import { objectKind, objectRatio } from './objectKind'
import { ObjectTile, type WallPlace } from './ObjectTile'
import { useWall } from './useWall'
import { layoutWall, middleOf, stepRow } from './wallLayout'

export interface ObjectWallProps {
  items: AssetDTO[]
  /** Folder, search and order. When it changes, the wall starts at the top again. */
  scope?: string
  selectedAssetId: string | null
  selectedAssetIds: string[]
  onSelectAsset: (asset: AssetDTO) => void
  /** The keyboard goes there, and what is ticked stays ticked. Without it a key selects like a click. */
  onMoveTo?: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onContextMenuAsset: (e: ReactMouseEvent, asset: AssetDTO) => void
  onColumnsChange: (columns: number) => void
  /** The last rows come into reach: time to load more. */
  onNearEnd?: () => void
  /** Where these things lie, when that is not simply the library. Keep it the same object between two draws. */
  place?: WallPlace
  /** Many were picked with a frame. Without it they are the ones checked in the library. */
  onPickMany?: (ids: string[]) => void
  /** Every tile a square, for looking things over instead of looking at them. */
  square?: boolean
  /** Names under the tiles. Without them the one under the pointer is named. */
  names?: boolean
  /** Scrolls away with the wall, above the first row. */
  header?: ReactNode
  footer?: ReactNode
}

export function ObjectWall({
  items, scope = '', selectedAssetId, selectedAssetIds, onSelectAsset, onMoveTo = onSelectAsset, onOpenAsset, onToggleCheck, onContextMenuAsset, onColumnsChange, onNearEnd, place, onPickMany, square = false, names = true, header, footer,
}: ObjectWallProps) {
  const isMobile = useIsMobile()
  const tile = useLibraryZoomStore((s) => s.tileSizePx)
  const stepZoom = useLibraryZoomStore((s) => s.stepZoom)
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const setSelectedAssetIds = useUIStore((s) => s.setSelectedAssetIds)
  const scroller = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)

  const kinds = useMemo(() => items.map(objectKind), [items])
  const ratios = useMemo(() => items.map((asset, i) => (square ? 1 : objectRatio(asset, kinds[i]))), [items, kinds, square])
  const gap = isMobile ? 10 : tile < 168 ? 12 : tile > 290 ? 22 : 16
  const rowGap = names ? 40 : gap
  const target = isMobile ? Math.min(tile * 0.62, 150) : tile * 0.92
  const ids = useMemo(() => items.map((a) => a.id), [items])
  const picked = useMemo(() => (selectedAssetId ? ids.indexOf(selectedAssetId) : -1), [ids, selectedAssetId])
  const lay = useCallback((width: number) => layoutWall(ratios, width, target, gap, rowGap), [gap, ratios, rowGap, target])
  const { rows, height, ready, from, to, front, holdOn } = useWall(scroller, canvas, { lay, ids, picked, scope })

  // Without a focused object the arrow keys move by the number of objects in a row. Rows differ, so the average has to do.
  const perRow = Math.max(1, Math.round(items.length / Math.max(1, rows.length)))
  useEffect(() => onColumnsChange(perRow), [onColumnsChange, perRow])
  const nearEnd = ready && to >= rows.length - 4
  useEffect(() => { if (nearEnd) onNearEnd?.() }, [items, nearEnd, onNearEnd])
  // Tab stops once in the wall: at the object picked last, or at the first one in sight. Arrow keys do the rest.
  const drawn = picked >= (rows[from]?.from ?? 0) && picked < (rows[to - 1]?.to ?? 0)
  const tabStop = drawn ? picked : rows[front]?.from ?? 0

  const prefetch = useCallback(() => { void import('../LibraryBatchDock') }, [])
  const marquee = useMarqueeSelection({
    containerRef: scroller, itemIds: ids, selectedIds: selectedAssetIds, enabled: !isMobile && items.length > 0,
    reducedMotion, onSelectionChange: onPickMany ?? setSelectedAssetIds, onPrefetchDock: prefetch,
  })
  const checked = useMemo(() => new Set(selectedAssetIds), [selectedAssetIds])
  const stack = useMemo(() => items.filter((a) => checked.has(a.id)), [checked, items])

  useEffect(() => {
    const el = scroller.current
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const under = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-asset-tile]') : null
      holdOn(under, under && extractTileAssetId(under))
      stepZoom(e.deltaY < 0 ? 18 : -18)
    }
    const onKey = (e: KeyboardEvent) => {
      if ((!e.metaKey && !e.ctrlKey) || e.altKey || isEditableTarget(e.target)) return
      const step = e.key === '+' || e.key === '=' ? 24 : e.key === '-' || e.key === '_' ? -24 : 0
      if (!step) return
      e.preventDefault()
      stepZoom(step)
    }
    el?.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKey)
    return () => { el?.removeEventListener('wheel', onWheel); window.removeEventListener('keydown', onKey) }
  }, [holdOn, stepZoom])

  const pickMany = onPickMany ?? setSelectedAssetIds
  const select = useCallback((asset: AssetDTO, e?: ReactMouseEvent) => {
    const many = e && pickWith(e, asset.id, ids, selectedAssetId, selectedAssetIds)
    if (many) return pickMany(many)
    onSelectAsset(asset)
    focusAssetTile(asset.id)
  }, [ids, onSelectAsset, pickMany, selectedAssetId, selectedAssetIds])
  // Up and down go to the object right above or below. Going on in the same direction keeps to the line it started from.
  const line = useRef({ at: -1, x: 0 })
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    const tile = (e.target as Element).closest<HTMLElement>('[data-asset-tile]')
    const at = tile ? ids.indexOf(extractTileAssetId(tile) ?? '') : picked
    if (!step || at < 0 || e.metaKey || e.ctrlKey || e.altKey) return
    e.preventDefault()
    const x = line.current.at === at ? line.current.x : middleOf(rows, ratios, gap, at)
    const to = stepRow(rows, ratios, gap, at, step, x)
    line.current = { at: to, x }
    // With ⇧ everything on the way there is ticked too.
    if (e.shiftKey) pickMany([...new Set([...selectedAssetIds, ...ids.slice(Math.min(at, to), Math.max(at, to) + 1)])])
    onMoveTo(items[to])
    focusAssetTile(ids[to])
  }

  // Tiles lie side by side in one list, not in rows, so a new layout moves them and does not build them again.
  const tiles = ready ? rows.slice(from, to).flatMap((row) => {
    let x = 0
    return items.slice(row.from, row.to).map((asset, i) => {
      const at = row.from + i
      const left = Math.round(x)
      const right = Math.round(x + ratios[at] * row.height)
      x += ratios[at] * row.height + gap
      return (
        <ObjectTile key={asset.id} asset={asset} kind={kinds[at]} left={left} top={Math.round(row.top)} width={right - left} height={Math.round(row.height)}
          active={at === picked} checked={checked.has(asset.id)} anyChecked={checked.size > 0} tabStop={at === tabStop}
          dragSelection={checked.has(asset.id) ? stack : undefined} place={place}
          onSelect={select} onOpen={onOpenAsset} onToggleCheck={onToggleCheck} onContextMenu={onContextMenuAsset} />
      )
    })
  }) : null

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} data-testid="library-virtual-canvas" data-object-wall="" data-names={names || undefined} onPointerDown={marquee.handlePointerDown} onKeyDown={onKeyDown}
        className={`obj-wall ${marquee.active ? 'select-none' : ''}`}>
        {header}
        <div ref={canvas} className="relative" style={{ height }}>{tiles}</div>
        {footer && <div className="mt-10 flex flex-col items-center gap-10">{footer}</div>}
        <MarqueeSelectionLayer active={marquee.active} rect={marquee.rect} cursor={marquee.cursor} mode={marquee.mode}
          liveCount={marquee.liveCount} settle={marquee.settle} reducedMotion={reducedMotion} />
      </div>
    </div>
  )
}
