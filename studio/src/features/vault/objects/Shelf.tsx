import { useCallback, useEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import type { AssetDTO } from '../../../api/types.gen'
import { useIsMobile } from '../../../app/useIsMobile'
import { nextTo } from '../../../components/page/useArrowFocus'
import { useSeen } from '../../../components/page/useSeen'
import { useUIStore } from '../../../state/ui'
import { MarqueeSelectionLayer } from '../MarqueeSelectionLayer'
import { pickWith } from '../pickWith'
import { focusAssetTile } from '../useLibraryKeyboard'
import { extractTileAssetId, useMarqueeSelection } from '../useMarqueeSelection'
import { objectKind, objectRatio } from './objectKind'
import { ObjectTile, type WallPlace } from './ObjectTile'

export interface ShelfProps {
  items: AssetDTO[]
  /** Folder, search and order. When it changes, it starts at the top again. */
  scope?: string
  selectedAssetId: string | null
  selectedAssetIds: string[]
  onSelectAsset: (asset: AssetDTO) => void
  /** The keyboard goes there, and what is ticked stays ticked. */
  onMoveTo?: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onContextMenuAsset: (e: MouseEvent, asset: AssetDTO) => void
  onNearEnd?: () => void
  place?: WallPlace
  footer?: ReactNode
}

/** What stands on a shelf: the thing itself, as large as fits into this much room, and what a click on the words beside it does. */
export interface OnShelf {
  tile: (asset: AssetDTO, width: number, height: number) => ReactNode
  select: (asset: AssetDTO, e?: MouseEvent) => void
}

function End({ onReach }: { onReach: () => void }) {
  const mark = useRef<HTMLDivElement>(null)
  const near = useSeen(mark, '900px')
  const reach = useRef(onReach)
  useEffect(() => { reach.current = onReach })
  useEffect(() => { if (near) reach.current() }, [near])
  return <div ref={mark} aria-hidden="true" />
}

/**
 * The things of the library in another arrangement than the wall. They are the same tiles, so they are picked with the mouse, with a
 * frame and with the keys, dragged and opened just like there. Only how they lie is up to whoever sets them.
 */
export function Shelf({
  testId, items, scope = '', selectedAssetId, selectedAssetIds, onSelectAsset, onMoveTo = onSelectAsset, onOpenAsset, onToggleCheck, onContextMenuAsset, onNearEnd, place, footer, children,
}: ShelfProps & { testId: string; children: (on: OnShelf) => ReactNode }) {
  const isMobile = useIsMobile()
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const pickMany = useUIStore((s) => s.setSelectedAssetIds)
  const scroller = useRef<HTMLDivElement>(null)
  const ids = useMemo(() => items.map((asset) => asset.id), [items])
  const checked = useMemo(() => new Set(selectedAssetIds), [selectedAssetIds])
  const stack = useMemo(() => items.filter((asset) => checked.has(asset.id)), [checked, items])
  const marquee = useMarqueeSelection({ containerRef: scroller, itemIds: ids, selectedIds: selectedAssetIds, enabled: !isMobile && items.length > 0, reducedMotion, onSelectionChange: pickMany })

  useEffect(() => { scroller.current?.scrollTo?.({ top: 0 }) }, [scope])
  const tileOf = (id: string) => [...(scroller.current?.querySelectorAll<HTMLElement>('[data-asset-tile]') ?? [])].find((tile) => extractTileAssetId(tile) === id)
  useEffect(() => { if (selectedAssetId) tileOf(selectedAssetId)?.scrollIntoView?.({ block: 'nearest' }) }, [selectedAssetId])

  const select = useCallback((asset: AssetDTO, e?: MouseEvent) => {
    const many = e && pickWith(e, asset.id, ids, selectedAssetId, selectedAssetIds)
    if (many) return pickMany(many)
    onSelectAsset(asset)
    focusAssetTile(asset.id)
  }, [ids, onSelectAsset, pickMany, selectedAssetId, selectedAssetIds])

  // Left and right are the next and the last one, wherever the library is. Up and down depend on how they lie here.
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.metaKey || e.ctrlKey || e.altKey) return
    const from = (e.target as Element).closest<HTMLElement>('[data-asset-tile]') ?? (selectedAssetId ? tileOf(selectedAssetId) : null)
    if (!from) return
    e.preventDefault()
    const to = nextTo([...scroller.current!.querySelectorAll<HTMLElement>('[data-asset-tile]')], from, e.key)
    const [here, there] = [from, to].map((tile) => ids.indexOf((tile && extractTileAssetId(tile)) ?? ''))
    if (there < 0) return
    if (e.shiftKey) pickMany([...new Set([...selectedAssetIds, ...ids.slice(Math.min(here, there), Math.max(here, there) + 1)])])
    onMoveTo(items[there])
    focusAssetTile(ids[there])
  }

  const stop = selectedAssetId && ids.includes(selectedAssetId) ? selectedAssetId : ids[0]
  const tile = (asset: AssetDTO, width: number, height: number) => {
    const kind = objectKind(asset)
    const ratio = objectRatio(asset, kind)
    const high = Math.min(height, width / ratio)
    return (
      <ObjectTile key={asset.id} asset={asset} kind={kind} width={Math.round(high * ratio)} height={Math.round(high)}
        active={asset.id === selectedAssetId} checked={checked.has(asset.id)} anyChecked={checked.size > 0} tabStop={asset.id === stop}
        dragSelection={checked.has(asset.id) ? stack : undefined} place={place} onSelect={select} onOpen={onOpenAsset} onToggleCheck={onToggleCheck} onContextMenu={onContextMenuAsset} />
    )
  }

  return (
    <div ref={scroller} data-testid={testId} data-object-wall="" onPointerDown={marquee.handlePointerDown} onKeyDown={onKeyDown} className={`obj-wall ${marquee.active ? 'select-none' : ''}`}>
      {children({ tile, select })}
      {onNearEnd && <End key={items.length} onReach={onNearEnd} />}
      {footer && <div className="mt-10 flex justify-center">{footer}</div>}
      <MarqueeSelectionLayer active={marquee.active} rect={marquee.rect} cursor={marquee.cursor} mode={marquee.mode} liveCount={marquee.liveCount} settle={marquee.settle} reducedMotion={reducedMotion} />
    </div>
  )
}
