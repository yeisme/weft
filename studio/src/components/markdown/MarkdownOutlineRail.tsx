import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowDownToLine, ArrowUpToLine, Check, CheckCircle2, Copy, Search, X } from 'lucide-react'
import { host } from '../../host'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useUIStore } from '../../state/ui'

export interface OutlineHeading {
  id: string
  level: 1 | 2 | 3
  text: string
}

const TICK_WIDTH: Record<1 | 2 | 3, number> = { 1: 16, 2: 12, 3: 8 }

function byId(root: HTMLElement, id: string): HTMLElement | null {
  const safe = typeof CSS !== 'undefined' && CSS.escape ? `#${CSS.escape(id)}` : `[id="${id.replace(/"/g, '\\"')}"]`
  return root.querySelector<HTMLElement>(safe)
}

/** True when the OS asks for less motion; JS-driven smooth scrolling must honour it too. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const HEADING_SELECTOR = 'h1[id],h2[id],h3[id]'

/** The visible title only: controls inside a heading (the H2 "copy section" button) are not part of it. */
function headingText(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement
  clone.querySelectorAll('button').forEach((control) => control.remove())
  return (clone.textContent ?? '').trim()
}

/** Collects `h1–h3[id]` inside the scroll container in document order. */
export function collectHeadings(container: HTMLElement | null): OutlineHeading[] {
  if (!container) return []
  return Array.from(container.querySelectorAll<HTMLElement>(HEADING_SELECTOR), (el) => ({
    id: el.id,
    level: Number(el.tagName[1]) as 1 | 2 | 3,
    text: headingText(el),
  }))
}

function sameHeadings(a: OutlineHeading[], b: OutlineHeading[]): boolean {
  return a.length === b.length && a.every((h, i) => h.id === b[i]!.id && h.level === b[i]!.level && h.text === b[i]!.text)
}

/**
 * Index of the heading whose section currently occupies the viewport: the last heading whose top
 * edge is at or above the threshold line (≈ 1/3 down), so a heading scrolled past still counts.
 */
export function activeHeadingIndex(offsets: number[], viewportHeight: number): number {
  if (offsets.length === 0) return -1
  const threshold = viewportHeight * 0.34
  let active = 0
  for (let i = 0; i < offsets.length; i += 1) {
    if (offsets[i]! <= threshold) active = i
    else break
  }
  return active
}

/** Whole-number reading progress (0–100) of a scroll container; 0 when nothing can scroll. */
export function readingProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const range = scrollHeight - clientHeight
  if (range <= 0) return 0
  return Math.round(Math.min(1, Math.max(0, scrollTop / range)) * 100)
}

/**
 * #27 Outline rail — a 16px column of ticks on the `side` edge of the document canvas (`left` in
 * /build, so it reads as part of the article's left margin). One tick per H1–H3; the viewport's
 * active section tick turns `--ink`. Hover or keyboard focus expands a 240px frosted-glass `<nav>`
 * card with a reading-progress bar, smooth scroll-to-heading and a one-click "copy section
 * heading" action per row. Pass `className="hidden lg:flex"` to hide it below 1024px.
 */
export function MarkdownOutlineRail({
  scrollRef,
  open,
  onOpenChange,
  side = 'left',
  className = 'flex',
}: {
  /** The scrolling element that contains the rendered headings. */
  scrollRef: RefObject<HTMLElement | null>
  /** Controlled expanded state (so the status bar can open it too). */
  open: boolean
  onOpenChange: (next: boolean) => void
  /** Which edge of the canvas the rail hugs; the expanded card opens inward from it. */
  side?: 'left' | 'right'
  /** Owns the `display` utility (the rail ships none) so `hidden lg:flex` can never be defeated. */
  className?: string
}) {
  const dt = useDocsT()
  const mt = useM20EditorT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [headings, setHeadings] = useState<OutlineHeading[]>([])
  const [taskStats, setTaskStats] = useState<{ done: number; total: number }>({ done: 0, total: 0 })
  const [filter, setFilter] = useState('')
  const [active, setActive] = useState(0)
  const [progress, setProgress] = useState(0)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current)
    },
    [],
  )

  // Re-scan headings & task checkboxes when the document changes (MutationObserver keeps it cheap and live).
  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    const update = () => {
      const next = collectHeadings(root)
      setHeadings((prev) => (sameHeadings(prev, next) ? prev : next))
      const boxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
      let done = 0
      boxes.forEach((b) => {
        if (b.checked) done += 1
      })
      const total = boxes.length
      setTaskStats((prev) => (prev.done === done && prev.total === total ? prev : { done, total }))
    }
    update()
    const mo = new MutationObserver(update)
    mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['checked'] })
    return () => mo.disconnect()
  }, [scrollRef])

  // Track the active section + reading progress on scroll (rAF-throttled) and when the headings change.
  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    let raf = 0
    const measure = () => {
      raf = 0
      const rootTop = root.getBoundingClientRect().top
      const offsets = Array.from(root.querySelectorAll<HTMLElement>(HEADING_SELECTOR), (el) => el.getBoundingClientRect().top - rootTop)
      setActive(activeHeadingIndex(offsets, root.clientHeight))
      setProgress(readingProgress(root.scrollTop, root.scrollHeight, root.clientHeight))
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure)
    }
    measure()
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      if (raf) cancelAnimationFrame(raf)
      root.removeEventListener('scroll', onScroll)
    }
  }, [scrollRef, headings])

  const jump = useCallback(
    (id: string) => {
      const el = scrollRef.current ? byId(scrollRef.current, id) : null
      if (!el) return
      el.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
      onOpenChange(false)
    },
    [onOpenChange, scrollRef],
  )

  const jumpEdge = useCallback(
    (edge: 'top' | 'bottom') => {
      const root = scrollRef.current
      if (!root) return
      const top = edge === 'top' ? 0 : root.scrollHeight
      if (typeof root.scrollTo === 'function') {
        root.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      } else {
        root.scrollTop = top
      }
    },
    [scrollRef],
  )

  const filteredHeadings = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return headings
      .map((h, idx) => ({ h, idx }))
      .filter(({ h }) => !q || h.text.toLowerCase().includes(q))
  }, [headings, filter])

  const copyHeading = useCallback(
    async (heading: OutlineHeading) => {
      try {
        await host.copyText(heading.text)
      } catch {
        return
      }
      pushToast({ tone: 'success', title: dt('outlineRailCopied') })
      setCopiedId(heading.id)
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopiedId((cur) => (cur === heading.id ? null : cur)), 1400)
    },
    [dt, pushToast],
  )

  const ticks = useMemo(
    () =>
      headings.map((h, idx) => (
        <button
          key={h.id}
          type="button"
          data-testid={`md-outline-tick-${idx}`}
          aria-label={dt('outlineRailJump', { title: h.text })}
          tabIndex={-1}
          onClick={() => jump(h.id)}
          className="group/tick flex h-3 w-4 items-center justify-center"
        >
          <span
            style={{ width: TICK_WIDTH[h.level] }}
            className={`block h-px rounded-full transition-colors duration-[var(--dur-micro)] ${
              idx === active ? 'bg-[var(--ink)]' : 'bg-[var(--line-strong)] group-hover/tick:bg-[var(--ink-2)]'
            }`}
          />
        </button>
      )),
    [active, dt, jump, headings],
  )

  if (headings.length === 0) return null

  return (
    <div
      data-testid="md-outline-rail"
      data-side={side}
      data-open={open}
      className={`relative w-4 shrink-0 flex-col items-center ${side === 'left' ? 'order-first' : ''} ${className}`}
      onMouseEnter={() => onOpenChange(true)}
      onMouseLeave={() => onOpenChange(false)}
      onFocus={() => onOpenChange(true)}
    >
      <div className="sticky top-6 flex flex-col items-center gap-1.5 py-2">{ticks}</div>
      {open && (
        <nav
          aria-label={dt('outlineRailLabel')}
          data-testid="md-outline-nav"
          data-side={side}
          className={`weft-glass-float absolute top-2 z-[65] max-h-[min(60vh,calc(100dvh-10rem))] w-60 overflow-y-auto rounded-[var(--radius-card)] border border-[var(--line-strong)] p-2 shadow-[var(--shadow-float)] ${
            side === 'left' ? 'left-1' : 'right-1'
          }`}
        >
          <div className="mb-2 px-2">
            <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-3)]">
              <span>{dt('outlineRailLabel')}</span>
              <div className="flex items-center gap-1">
                {taskStats.total > 0 && (
                  <span
                    data-testid="md-outline-tasks-progress"
                    className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[9.5px] font-medium normal-case text-[var(--ink-2)] tabular-nums"
                  >
                    <CheckCircle2 className="h-2.5 w-2.5 text-[var(--ok)]" />
                    {mt('outline.tasksProgress', { done: taskStats.done, total: taskStats.total })}
                  </span>
                )}
                <span data-testid="md-outline-progress-label" className="font-mono tabular-nums">
                  {progress}%
                </span>
                <button
                  type="button"
                  data-testid="md-outline-jump-top"
                  title={mt('jump.top')}
                  aria-label={mt('jump.top')}
                  onClick={() => jumpEdge('top')}
                  className="rounded-[4px] p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <ArrowUpToLine className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  data-testid="md-outline-jump-bottom"
                  title={mt('jump.bottom')}
                  aria-label={mt('jump.bottom')}
                  onClick={() => jumpEdge('bottom')}
                  className="rounded-[4px] p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <ArrowDownToLine className="h-3 w-3" />
                </button>
              </div>
            </div>
            <div
              role="progressbar"
              aria-label={dt('outlineRailProgress')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              data-testid="md-outline-progress"
              className="mt-1 h-0.5 overflow-hidden rounded-full bg-[var(--bg-active)]"
            >
              <div
                data-testid="md-outline-progress-fill"
                style={{ width: `${progress}%` }}
                className="h-full rounded-full bg-[var(--signal)] transition-[width] duration-[var(--dur-micro)]"
              />
            </div>
            <div className="relative mt-2 flex items-center">
              <Search className="pointer-events-none absolute left-2 h-3 w-3 text-[var(--ink-3)]" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                data-testid="md-outline-filter"
                placeholder={mt('outline.filterPlaceholder')}
                className="h-6 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] pr-6 pl-6 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
              />
              {filter && (
                <button
                  type="button"
                  aria-label={mt('outline.filterClear')}
                  onClick={() => setFilter('')}
                  className="absolute right-1.5 rounded-[4px] p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
          {filteredHeadings.length === 0 ? (
            <p data-testid="md-outline-empty" className="px-2 py-2 text-center text-[11px] text-[var(--ink-3)]">
              {mt('outline.noMatches')}
            </p>
          ) : (
            filteredHeadings.map(({ h, idx }) => (
              <div
                key={h.id}
                className={`group/row flex items-center rounded-[var(--radius-chip)] transition-colors ${
                  idx === active ? 'bg-[var(--bg-hover)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <button
                  type="button"
                  data-testid={`md-outline-item-${idx}`}
                  aria-current={idx === active ? 'location' : undefined}
                  onClick={() => jump(h.id)}
                  style={{ paddingLeft: 8 + (h.level - 1) * 10 }}
                  className={`min-w-0 flex-1 truncate py-1.5 pr-1 text-left text-xs cursor-pointer ${
                    idx === active ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  {h.text}
                </button>
                <button
                  type="button"
                  data-testid={`md-outline-copy-${idx}`}
                  aria-label={`${dt('outlineRailCopyHeading')}: ${h.text}`}
                  title={dt('outlineRailCopyHeading')}
                  onClick={() => void copyHeading(h)}
                  className="mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-chip)] text-[var(--ink-3)] opacity-0 transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--ink)] focus-visible:opacity-100 group-hover/row:opacity-100 cursor-pointer"
                >
                  {copiedId === h.id ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
                </button>
              </div>
            ))
          )}
        </nav>
      )}
    </div>
  )
}
