import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { host } from '../../host'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useUIStore } from '../../state/ui'
import { MarkdownOutlineNav } from './MarkdownOutlineNav'
import {
  activeHeadingIndex,
  byId,
  collectHeadings,
  HEADING_SELECTOR,
  headingLink,
  prefersReducedMotion,
  readingProgress,
  sameHeadings,
  TICK_WIDTH,
  type OutlineHeading,
} from './outlineRailUtils'

export {
  activeHeadingIndex,
  collectHeadings,
  headingLink,
  prefersReducedMotion,
  readingProgress,
  type OutlineHeading,
}

const HOVER_OPEN_DELAY_MS = 90
const HOVER_CLOSE_DELAY_MS = 240

/**
 * #27 Outline rail — a 24px (`w-6`) hover-trigger column of ticks on the `side` edge of the
 * document canvas. Hovering opens a frosted-glass `<nav>` drawer with 90ms/240ms anti-flicker
 * grace timers, a Pin lock toggle, active-item auto-scroll, reading progress, and draggable rows.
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
  const pushToast = useUIStore((s) => s.pushToast)

  const [headings, setHeadings] = useState<OutlineHeading[]>([])
  const [taskStats, setTaskStats] = useState<{ done: number; total: number }>({ done: 0, total: 0 })
  const [filter, setFilter] = useState('')
  const [compactDepth, setCompactDepth] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [active, setActive] = useState(0)
  const [progress, setProgress] = useState(0)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const navRef = useRef<HTMLElement>(null)

  const effectiveOpen = open || pinned

  const clearHoverTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current)
      clearHoverTimers()
    },
    [clearHoverTimers],
  )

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
    mo.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['checked'],
    })
    return () => mo.disconnect()
  }, [scrollRef])

  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    let raf = 0
    const measure = () => {
      raf = 0
      const rootTop = root.getBoundingClientRect().top
      const offsets = Array.from(
        root.querySelectorAll<HTMLElement>(HEADING_SELECTOR),
        (el) => el.getBoundingClientRect().top - rootTop,
      )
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

  useEffect(() => {
    if (!effectiveOpen || active < 0) return
    const row = navRef.current?.querySelector<HTMLElement>(`[data-testid="md-outline-item-${active}"]`)
    row?.scrollIntoView?.({ block: 'nearest' })
  }, [active, effectiveOpen])

  const handleMouseEnter = () => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (effectiveOpen || openTimerRef.current !== null) return
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null
      onOpenChange(true)
    }, HOVER_OPEN_DELAY_MS)
  }

  const handleMouseLeave = () => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (pinned || closeTimerRef.current !== null) return
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      onOpenChange(false)
    }, HOVER_CLOSE_DELAY_MS)
  }

  const jump = useCallback(
    (id: string) => {
      const el = scrollRef.current ? byId(scrollRef.current, id) : null
      if (!el) return
      el.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
      if (!pinned) onOpenChange(false)
    },
    [onOpenChange, pinned, scrollRef],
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
      .filter(({ h }) => (!compactDepth || h.level <= 2) && (!q || h.text.toLowerCase().includes(q)))
  }, [compactDepth, filter, headings])

  const copyHeading = useCallback(
    async (heading: OutlineHeading) => {
      try {
        await host.copyText(headingLink(heading))
      } catch {
        return
      }
      pushToast({ tone: 'success', title: dt('outlineRailCopied') })
      setCopiedId(heading.id)
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(
        () => setCopiedId((cur) => (cur === heading.id ? null : cur)),
        1400,
      )
    },
    [dt, pushToast],
  )

  const ticks = useMemo(
    () =>
      headings.map((h, idx) => {
        const isActive = idx === active
        return (
          <button
            key={h.id}
            type="button"
            data-testid={`md-outline-tick-${idx}`}
            aria-label={dt('outlineRailJump', { title: h.text })}
            tabIndex={-1}
            onClick={() => jump(h.id)}
            className="group/tick flex h-3 w-6 items-center justify-center cursor-pointer"
          >
            <span
              style={{ width: isActive ? 18 : TICK_WIDTH[h.level] }}
              className={`block rounded-full transition-all duration-[var(--dur-micro)] ${
                isActive
                  ? 'h-[2.5px] bg-[var(--signal)] shadow-[0_0_0_2px_var(--signal-bg)]'
                  : 'h-[1.5px] bg-[var(--line-strong)] group-hover/tick:bg-[var(--ink-2)]'
              }`}
            />
          </button>
        )
      }),
    [active, dt, jump, headings],
  )

  if (headings.length === 0) return null

  return (
    <div
      data-testid="md-outline-rail"
      data-side={side}
      data-open={effectiveOpen}
      data-pinned={pinned ? 'true' : 'false'}
      className={`relative w-6 shrink-0 flex-col items-center ${side === 'left' ? 'order-first' : ''} ${className}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={() => {
        if (closeTimerRef.current !== null) {
          clearTimeout(closeTimerRef.current)
          closeTimerRef.current = null
        }
        onOpenChange(true)
      }}
    >
      <div className="sticky top-6 flex w-6 flex-col items-center gap-1.5 py-2">{ticks}</div>
      <MarkdownOutlineNav
        navRef={navRef}
        scrollRef={scrollRef}
        side={side}
        effectiveOpen={effectiveOpen}
        pinned={pinned}
        onTogglePin={() => {
          setPinned((prev) => {
            const next = !prev
            if (next) {
              clearHoverTimers()
              onOpenChange(true)
            }
            return next
          })
        }}
        taskStats={taskStats}
        compactDepth={compactDepth}
        onToggleCompactDepth={() => setCompactDepth((v) => !v)}
        progress={progress}
        onJumpEdge={jumpEdge}
        filter={filter}
        onFilterChange={setFilter}
        filteredHeadings={filteredHeadings}
        active={active}
        copiedId={copiedId}
        onJump={jump}
        onCopyHeading={(h) => void copyHeading(h)}
      />
    </div>
  )
}
