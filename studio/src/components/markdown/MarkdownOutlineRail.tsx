import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react'
import { useDocsT } from '../../i18n/m18DocsCopy'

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

/** Collects `h1–h3[id]` inside the scroll container in document order. */
export function collectHeadings(container: HTMLElement | null): OutlineHeading[] {
  if (!container) return []
  const out: OutlineHeading[] = []
  container.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id]').forEach((el) => {
    out.push({ id: el.id, level: Number(el.tagName[1]) as 1 | 2 | 3, text: (el.textContent ?? '').trim() })
  })
  return out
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

/**
 * #27 Floating outline ticks — a 12px rail on the right edge of the document canvas. One tick per
 * H1–H3; the viewport's active section tick turns `--ink`. Hover or keyboard focus expands a
 * 240px frosted-glass `<nav>` card with smooth scroll-to-heading. Hidden below 1024px.
 */
export function MarkdownOutlineRail({
  scrollRef,
  open,
  onOpenChange,
  className = '',
}: {
  /** The scrolling element that contains the rendered headings. */
  scrollRef: RefObject<HTMLElement | null>
  /** Controlled expanded state (so the status bar can open it too). */
  open: boolean
  onOpenChange: (next: boolean) => void
  className?: string
}) {
  const dt = useDocsT()
  const [headings, setHeadings] = useState<OutlineHeading[]>([])
  const [active, setActive] = useState(0)

  // Re-scan headings when the document changes (MutationObserver keeps it cheap and live).
  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    const update = () => setHeadings(collectHeadings(root))
    update()
    const mo = new MutationObserver(update)
    mo.observe(root, { childList: true, subtree: true, characterData: true })
    return () => mo.disconnect()
  }, [scrollRef])

  // Track the active section on scroll (rAF-throttled) and whenever the heading list changes.
  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    let raf = 0
    const measure = () => {
      raf = 0
      const rootTop = root.getBoundingClientRect().top
      const offsets = collectHeadings(root).map((h) => {
        const el = byId(root, h.id)
        return el ? el.getBoundingClientRect().top - rootTop : Number.POSITIVE_INFINITY
      })
      setActive(activeHeadingIndex(offsets, root.clientHeight))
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
      el.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
      onOpenChange(false)
    },
    [onOpenChange, scrollRef],
  )

  const ticks = useMemo(
    () =>
      headings.map((h, idx) => (
        <button
          key={h.id}
          type="button"
          data-testid={`md-outline-tick-${idx}`}
          aria-label={dt('outlineRailJump', { title: h.text })}
          tabIndex={open ? 0 : -1}
          onClick={() => jump(h.id)}
          className="group/tick flex h-3 w-3 items-center justify-center"
        >
          <span
            style={{ width: TICK_WIDTH[h.level] }}
            className={`block h-px rounded-full transition-colors duration-[var(--dur-micro)] ${
              idx === active ? 'bg-[var(--ink)]' : 'bg-[var(--line-strong)] group-hover/tick:bg-[var(--ink-2)]'
            }`}
          />
        </button>
      )),
    [active, dt, jump, open, headings],
  )

  if (headings.length === 0) return null

  return (
    <div
      data-testid="md-outline-rail"
      data-open={open}
      className={`relative flex w-3 shrink-0 flex-col items-center ${className}`}
      onMouseEnter={() => onOpenChange(true)}
      onMouseLeave={() => onOpenChange(false)}
      onFocus={() => onOpenChange(true)}
    >
      <div className="sticky top-6 flex flex-col items-center gap-1.5 py-2">{ticks}</div>
      {open && (
        <nav
          aria-label={dt('outlineRailLabel')}
          data-testid="md-outline-nav"
          className="weft-glass-float fixed top-24 right-6 z-[65] max-h-[60vh] w-60 overflow-y-auto rounded-[var(--radius-card)] border border-[var(--line-strong)] p-2 shadow-[var(--shadow-float)]"
        >
          <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-3)]">
            {dt('outlineRailLabel')}
          </div>
          {headings.map((h, idx) => (
            <button
              key={h.id}
              type="button"
              data-testid={`md-outline-item-${idx}`}
              aria-current={idx === active ? 'location' : undefined}
              onClick={() => jump(h.id)}
              style={{ paddingLeft: 8 + (h.level - 1) * 10 }}
              className={`block w-full truncate rounded-[var(--radius-chip)] py-1.5 pr-2 text-left text-xs transition-colors cursor-pointer ${
                idx === active
                  ? 'bg-[var(--bg-hover)] font-semibold text-[var(--ink)]'
                  : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              {h.text}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}
