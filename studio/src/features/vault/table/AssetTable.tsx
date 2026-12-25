import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import type { AssetDTO, AssetSortMode, CollectionDTO } from '../../../api/types.gen'
import { useIsMobile } from '../../../app/useIsMobile'
import { useI18n } from '../../../i18n'
import { useLibraryCraftT } from '../../../i18n/libraryCraftCopy'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'
import { useUIStore } from '../../../state/ui'
import { dragAssets } from '../dragAssets'
import { markInternalDragEnd } from '../dragPayload'
import { useFolders } from '../folders/FolderPicker'
import { MarqueeSelectionLayer } from '../MarqueeSelectionLayer'
import type { WallPlace } from '../objects/ObjectTile'
import { pickWith } from '../pickWith'
import { focusAssetTile } from '../useLibraryKeyboard'
import { useMarqueeSelection } from '../useMarqueeSelection'
import { columnsFor, type Column } from './columns'
import './table.css'

export interface AssetTableProps {
  items: AssetDTO[]
  /** All columns, for looking things up. Without it only the ones everybody needs. */
  wide?: boolean
  scope?: string
  sort?: AssetSortMode
  reverse?: boolean
  onSort?: (sort: AssetSortMode, reverse: boolean) => void
  place?: WallPlace
  selectedAssetId: string | null
  selectedAssetIds: string[]
  readOnly?: boolean
  onSelectAsset: (asset: AssetDTO) => void
  onOpenAsset: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onQuickRate?: (asset: AssetDTO, rating: number) => void
  onContextMenuAsset: (e: ReactMouseEvent, asset: AssetDTO) => void
  onNearEnd?: () => void
  footer?: ReactNode
}

const MARGIN = 10

/** The library as a list, like a window of the Finder: one line each, and a click on a heading puts all of it in that order. */
export function AssetTable({
  items, wide = false, scope = '', sort = 'newest', reverse = false, onSort, place, selectedAssetId, selectedAssetIds, readOnly = false,
  onSelectAsset, onOpenAsset, onToggleCheck, onQuickRate, onContextMenuAsset, onNearEnd, footer,
}: AssetTableProps) {
  const zh = useI18n().locale === 'zh-CN'
  const isMobile = useIsMobile()
  const { folders } = useFolders()
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const pickMany = useUIStore((s) => s.setSelectedAssetIds)
  const scroller = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState({ top: 0, height: 720 })
  const rowHeight = isMobile ? 56 : wide ? 44 : 36
  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders])
  const columns = useMemo(() => columnsFor(wide, zh).filter((c) => !isMobile || c.id === 'name'), [isMobile, wide, zh])
  const ids = useMemo(() => items.map((a) => a.id), [items])
  const checked = useMemo(() => new Set(selectedAssetIds), [selectedAssetIds])
  const stack = useMemo(() => items.filter((a) => checked.has(a.id)), [checked, items])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => setSeen({ top: el.scrollTop, height: el.clientHeight || 720 })
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watch?.observe(el)
    return () => { el.removeEventListener('scroll', measure); watch?.disconnect() }
  }, [])
  // Another folder, search or order starts at the top.
  const shown = useRef(scope)
  useLayoutEffect(() => {
    if (shown.current === scope) return
    shown.current = scope
    scroller.current?.scrollTo?.({ top: 0 })
  }, [scope])

  const from = Math.max(0, Math.floor(seen.top / rowHeight) - MARGIN)
  const to = Math.min(items.length, Math.ceil((seen.top + seen.height) / rowHeight) + MARGIN)
  const nearEnd = to >= items.length - 20
  useEffect(() => { if (nearEnd) onNearEnd?.() }, [items, nearEnd, onNearEnd])

  // The row that is picked with the arrow keys comes into sight, with the heading out of its way.
  const at = selectedAssetId ? ids.indexOf(selectedAssetId) : -1
  useEffect(() => {
    const el = scroller.current
    if (!el || at < 0) return
    const top = at * rowHeight
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + rowHeight > el.scrollTop + el.clientHeight - 120) el.scrollTop = top + rowHeight - el.clientHeight + 120
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when something else is picked
  }, [selectedAssetId])

  const marquee = useMarqueeSelection({ containerRef: scroller, itemIds: ids, selectedIds: selectedAssetIds, enabled: !isMobile && items.length > 0, reducedMotion, onSelectionChange: pickMany })
  const select = useCallback((asset: AssetDTO, e?: ReactMouseEvent) => {
    const many = e && pickWith(e, asset.id, ids, selectedAssetId, selectedAssetIds)
    if (many) return pickMany(many)
    onSelectAsset(asset)
    focusAssetTile(asset.id)
  }, [ids, onSelectAsset, pickMany, selectedAssetId, selectedAssetIds])

  return (
    <div ref={scroller} data-testid={wide ? 'library-ledger-view' : 'library-list-view'} className={`weft-table ${marquee.active ? 'select-none' : ''}`} role="table" aria-rowcount={items.length} aria-label={zh ? '素材列表' : 'Assets'}
      style={{ '--cols': columns.map((c) => c.width).join(' '), '--row': `${rowHeight}px`, '--least': isMobile ? '0px' : wide ? '1330px' : '600px' } as CSSProperties} onPointerDown={marquee.handlePointerDown}>
      {!isMobile && (
        <div role="row" className="weft-table-head">
          <span aria-hidden="true" />
          {columns.map((column) => <Heading key={column.id} column={column} sort={sort} reverse={reverse} onSort={onSort} />)}
        </div>
      )}
      <div role="rowgroup" style={{ position: 'relative', height: items.length * rowHeight }}>
        <div style={{ transform: `translateY(${from * rowHeight}px)` }}>
          {items.slice(from, to).map((asset, i) => (
            <Row key={asset.id} asset={asset} index={from + i} columns={columns} folders={folderById} zh={zh} place={place}
              active={asset.id === selectedAssetId} checked={checked.has(asset.id)} anyChecked={checked.size > 0} tabStop={at >= from && at < to ? from + i === at : i === 0}
              stack={checked.has(asset.id) ? stack : undefined} onSelect={select} onOpen={onOpenAsset} onToggleCheck={onToggleCheck} onRate={readOnly ? undefined : onQuickRate} onContextMenu={onContextMenuAsset} />
          ))}
        </div>
      </div>
      {footer && <div className="mt-8 flex justify-center">{footer}</div>}
      <MarqueeSelectionLayer active={marquee.active} rect={marquee.rect} cursor={marquee.cursor} mode={marquee.mode} liveCount={marquee.liveCount} settle={marquee.settle} reducedMotion={reducedMotion} />
    </div>
  )
}

function Heading({ column, sort, reverse, onSort }: { column: Column; sort: AssetSortMode; reverse: boolean; onSort?: AssetTableProps['onSort'] }) {
  const { sortBy, falls = false } = column
  if (!sortBy || !onSort) return <span role="columnheader" data-end={column.end || undefined}>{column.label}</span>
  const on = sort === sortBy
  const down = falls !== reverse
  return (
    <span role="columnheader" aria-sort={on ? (down ? 'descending' : 'ascending') : 'none'} data-end={column.end || undefined}>
      <button type="button" data-testid={`table-sort-${sortBy}`} data-on={on || undefined} onClick={() => onSort(sortBy, on ? !reverse : false)}>
        <span>{column.label}</span>{on && (down ? <ChevronDown size={12} strokeWidth={2.2} aria-hidden="true" /> : <ChevronUp size={12} strokeWidth={2.2} aria-hidden="true" />)}
      </button>
    </span>
  )
}

interface RowProps {
  asset: AssetDTO
  index: number
  columns: readonly Column[]
  folders: ReadonlyMap<string, CollectionDTO>
  zh: boolean
  place?: WallPlace
  active: boolean
  checked: boolean
  anyChecked: boolean
  tabStop: boolean
  stack?: AssetDTO[]
  onSelect: (asset: AssetDTO, e?: ReactMouseEvent) => void
  onOpen: (asset: AssetDTO) => void
  onToggleCheck: (id: string) => void
  onRate?: (asset: AssetDTO, rating: number) => void
  onContextMenu: (e: ReactMouseEvent, asset: AssetDTO) => void
}

const Row = memo(function Row({ asset, index, columns, folders, zh, place, active, checked, anyChecked, tabStop, stack, onSelect, onOpen, onToggleCheck, onRate, onContextMenu }: RowProps) {
  const { lct } = useLibraryCraftT()
  const g = useGalleryT()
  const ghost = useRef<(() => void) | null>(null)
  const title = asset.title || asset.id
  return (
    <div role="row" aria-rowindex={index + 1} aria-selected={active || checked} data-asset-tile="true" data-testid={`asset-row-${asset.id}`} data-selected={active || undefined} data-checked={checked || undefined} className="weft-table-row"
      draggable onClick={(e) => onSelect(asset, e)} onDoubleClick={() => onOpen(asset)} onContextMenu={(e) => onContextMenu(e, asset)}
      onDragStart={(e) => { ghost.current?.(); ghost.current = dragAssets(e, asset, stack?.length ? stack : [asset], place, g('drag.count', { count: stack?.length || 1 })) }}
      onDragEnd={() => { markInternalDragEnd(); ghost.current?.(); ghost.current = null }}>
      <button type="button" className="weft-table-tick" data-on={anyChecked || undefined} aria-pressed={checked} aria-label={lct('library.selectAssetAria', { title })} tabIndex={-1} onClick={(e) => { e.stopPropagation(); onToggleCheck(asset.id) }}><Check size={11} strokeWidth={3.2} aria-hidden="true" /></button>
      {columns.map((column) => (
        <span key={column.id} role="cell" data-col={column.id} data-end={column.end || undefined}>
          {column.id === 'name' && (
            <span role="button" tabIndex={tabStop ? 0 : -1} aria-label={title} className="weft-table-hit"
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                e.stopPropagation()
                onSelect(asset)
                onOpen(asset)
              }} />
          )}
          {column.cell({ asset, zh, folders, onRate })}
        </span>
      ))}
    </div>
  )
})
