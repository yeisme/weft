import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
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

export function filterCanvasSearchEntries(
  entries: readonly CanvasSearchEntry[],
  rawQuery: string,
): CanvasSearchEntry[] {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return []
  return entries.filter((entry) => {
    const hay = `${entry.title} ${entry.body} ${entry.node.kind} ${entry.kindLabel}`.toLowerCase()
    return hay.includes(q)
  })
}

export function CanvasSearchOverlay({
  open,
  entries,
  onFocusMatch,
  onClose,
}: CanvasSearchOverlayProps) {
  const { st } = useM13SpatialT()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const matches = useMemo(() => filterCanvasSearchEntries(entries, query), [entries, query])
  const clampedIndex = matches.length > 0 ? Math.min(activeIndex, matches.length - 1) : 0

  useEffect(() => {
    if (!open) return
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => cancelAnimationFrame(raf)
  }, [open])

  if (!open) return null

  const handleClose = () => {
    onFocusMatch(null)
    onClose()
  }

  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery)
    setActiveIndex(0)
    const nextMatches = filterCanvasSearchEntries(entries, nextQuery)
    onFocusMatch(nextMatches[0]?.node ?? null)
  }

  const stepMatch = (delta: number) => {
    if (matches.length === 0) return
    const nextIdx = (clampedIndex + delta + matches.length) % matches.length
    setActiveIndex(nextIdx)
    const hit = matches[nextIdx]
    if (hit) onFocusMatch(hit.node)
  }

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      handleClose()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      stepMatch(1)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      stepMatch(-1)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      stepMatch(e.shiftKey ? -1 : 1)
    }
  }

  const hasQuery = query.trim().length > 0

  return (
    <div
      data-testid="canvas-search-overlay"
      role="search"
      aria-label={st('canvas.searchNodes')}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="absolute top-3.5 right-3.5 z-[80] w-80 max-w-[calc(100%-28px)] overflow-hidden rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
    >
      <div className="flex items-center gap-1.5 px-2.5 py-2">
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          data-testid="canvas-search-input"
          placeholder={st('canvas.searchPlaceholder')}
          onChange={(e) => handleQueryChange(e.target.value)}
          onKeyDown={handleKeyDown}
          className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
        />

        {hasQuery && (
          <span
            data-testid="canvas-search-count"
            className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums text-[var(--ink-2)]"
          >
            {matches.length > 0
              ? st('canvas.searchMatchRatio', { current: clampedIndex + 1, total: matches.length })
              : st('canvas.searchNoMatch')}
          </span>
        )}

        <button
          type="button"
          data-testid="canvas-search-prev"
          aria-label={st('canvas.searchPrev')}
          title={st('canvas.searchPrev')}
          disabled={matches.length === 0}
          onClick={() => stepMatch(-1)}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-35 cursor-pointer"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-testid="canvas-search-next"
          aria-label={st('canvas.searchNext')}
          title={st('canvas.searchNext')}
          disabled={matches.length === 0}
          onClick={() => stepMatch(1)}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-35 cursor-pointer"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-testid="canvas-search-close"
          aria-label={st('canvas.searchClose')}
          title={st('canvas.searchClose')}
          onClick={handleClose}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {hasQuery && matches.length > 0 && (
        <div
          data-testid="canvas-search-results"
          className="max-h-44 overflow-y-auto border-t border-[var(--line)] bg-[var(--bg-surface)] p-1"
        >
          {matches.slice(0, 6).map((item, idx) => {
            const active = idx === clampedIndex
            return (
              <button
                key={item.node.id}
                type="button"
                data-testid={`canvas-search-hit-${item.node.id}`}
                onClick={() => {
                  setActiveIndex(idx)
                  onFocusMatch(item.node)
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--signal-bg)] font-medium text-[var(--signal)]'
                    : 'text-[var(--ink)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="truncate">{item.title || item.kindLabel}</span>
                <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)]">
                  {item.kindLabel}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
