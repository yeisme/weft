import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'

export interface CanvasSearchEntry {
  node: CanvasNodeDTO
  title: string
  body: string
  kindLabel: string
}

export interface CanvasSearchOverlayProps {
  open: boolean
  entries: readonly CanvasSearchEntry[]
  onFocusMatch: (node: CanvasNodeDTO | null) => void
  onClose: () => void
}

/** Rows that are listed. Further ones are reached with the arrow keys. */
const LISTED = 8

export function filterCanvasSearchEntries(entries: readonly CanvasSearchEntry[], rawQuery: string): CanvasSearchEntry[] {
  const words = rawQuery.trim().toLowerCase()
  if (!words) return []
  return entries.filter((entry) => `${entry.title} ${entry.body} ${entry.node.kind} ${entry.kindLabel}`.toLowerCase().includes(words))
}

/** Finds a card and brings it to the middle, while the board stays in sight. */
export function CanvasSearchOverlay({ open, entries, onFocusMatch, onClose }: CanvasSearchOverlayProps) {
  const { st } = useM13SpatialT()
  const field = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const matches = useMemo(() => filterCanvasSearchEntries(entries, query), [entries, query])
  const at = matches.length > 0 ? Math.min(active, matches.length - 1) : 0

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => { field.current?.focus(); field.current?.select() })
    return () => cancelAnimationFrame(frame)
  }, [open])
  if (!open) return null

  const close = () => { onFocusMatch(null); onClose() }
  const write = (next: string) => {
    setQuery(next)
    setActive(0)
    onFocusMatch(filterCanvasSearchEntries(entries, next)[0]?.node ?? null)
  }
  const step = (way: number) => {
    if (!matches.length) return
    const next = (at + way + matches.length) % matches.length
    setActive(next)
    onFocusMatch(matches[next].node)
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    const does: Record<string, () => void> = { Escape: close, ArrowDown: () => step(1), ArrowUp: () => step(-1), Enter: () => step(e.shiftKey ? -1 : 1) }
    const act = does[e.key]
    if (!act || e.nativeEvent.isComposing) return
    e.preventDefault()
    e.stopPropagation()
    act()
  }
  const button = (testId: string, label: string, Icon: typeof X, onClick: () => void, disabled = false) => (
    <button type="button" className="weft-icon-btn" data-size="sm" data-testid={testId} aria-label={label} title={label} disabled={disabled} onClick={onClick}><Icon size={15} strokeWidth={1.8} /></button>
  )
  const asked = query.trim().length > 0

  return (
    <div role="search" aria-label={st('canvas.searchNodes')} data-testid="canvas-search-overlay" className="weft-canvas-find weft-popover z-[80] rounded-[var(--radius-card)]" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div>
        <Search size={15} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
        <input ref={field} type="text" className="weft-bare-input" value={query} data-testid="canvas-search-input" aria-label={st('canvas.searchNodes')} placeholder={st('canvas.searchPlaceholder')} onChange={(e) => write(e.target.value)} onKeyDown={keys} />
        {asked && <small data-testid="canvas-search-count" role="status">{matches.length > 0 ? st('canvas.searchMatchRatio', { current: at + 1, total: matches.length }) : st('canvas.searchNoMatch')}</small>}
        {asked && matches.length > 1 && button('canvas-search-prev', st('canvas.searchPrev'), ChevronUp, () => step(-1))}
        {asked && matches.length > 1 && button('canvas-search-next', st('canvas.searchNext'), ChevronDown, () => step(1))}
        {button('canvas-search-close', st('canvas.searchClose'), X, close)}
      </div>
      {asked && matches.length > 0 && (
        <div data-testid="canvas-search-results" className="border-t border-[var(--line)] p-1.5">
          {matches.slice(0, LISTED).map(({ node, title, kindLabel }, i) => (
            <button key={node.id} type="button" className="weft-menu-row" data-testid={`canvas-search-hit-${node.id}`} aria-current={i === at || undefined} onClick={() => { setActive(i); onFocusMatch(node) }}>
              <span className="min-w-0 flex-1 truncate">{title || kindLabel}</span>
              <span className="weft-rail-count">{kindLabel}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
