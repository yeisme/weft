import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useUIStore } from '../../state/ui'

/** `--cover-progress` runs 0 → 1 over the first 140px of scroll. */
const COVER_COLLAPSE_PX = 140
/** Once the title has left the viewport it must come back this far before the header releases it. */
const TITLE_RELEASE_PX = 24

/**
 * The single vertical scroll region of a Build document (Live / Preview): cover banner, title block
 * and body share it, so the cover leaves with the content and reading height is maximised. While it
 * scrolls (rAF-throttled, no React render) it writes `--cover-progress` (0..1) onto the cover's own
 * wrapper — so only the cover subtree restyles, never the document body — and flips
 * `buildScrolledPastTitle` in the UI store when the title row has left the viewport; the header then
 * shows the sticky document icon + title. An element with no measurable height (jsdom,
 * `display: none`) never flips it.
 */
export function DocScrollRegion({
  scrollRef,
  titleAnchorRef,
  header,
  surface = 'canvas',
  children,
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  titleAnchorRef?: RefObject<HTMLDivElement | null>
  header?: ReactNode
  surface?: 'canvas' | 'surface'
  children: ReactNode
}) {
  const setScrolledPastTitle = useUIStore((s) => s.setBuildScrolledPastTitle)
  const mt = useM20EditorT()
  const headerRef = useRef<HTMLDivElement>(null)
  const progressBarRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    const cover = headerRef.current
    let raf = 0
    let past = false
    let lastProgress = ''
    let lastReadPct = ''
    const sync = () => {
      raf = 0
      const progress = Math.min(1, Math.max(0, root.scrollTop / COVER_COLLAPSE_PX)).toFixed(3)
      const maxScroll = Math.max(0, root.scrollHeight - root.clientHeight)
      const readPct = maxScroll > 0 ? Math.min(100, Math.max(0, (root.scrollTop / maxScroll) * 100)).toFixed(1) : '0'
      // Measure first, write after: reading layout after a style write would force a recalc every frame.
      const anchor = titleAnchorRef?.current?.getBoundingClientRect()
      const measurable = Boolean(anchor && anchor.height > 0)
      const gap = measurable ? anchor!.bottom - root.getBoundingClientRect().top : 0
      if (cover && progress !== lastProgress) {
        lastProgress = progress
        cover.style.setProperty('--cover-progress', progress)
      }
      if (progressBarRef.current && readPct !== lastReadPct) {
        lastReadPct = readPct
        progressBarRef.current.style.transform = `scaleX(${Number(readPct) / 100})`
      }
      if (!measurable) return
      const next = past ? gap < TITLE_RELEASE_PX : gap <= 0
      if (next !== past) {
        past = next
        setScrolledPastTitle(next)
      }
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(sync)
    }
    sync()
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      root.removeEventListener('scroll', onScroll)
      if (raf) cancelAnimationFrame(raf)
      cover?.style.removeProperty('--cover-progress')
      setScrolledPastTitle(false)
    }
  }, [scrollRef, titleAnchorRef, setScrolledPastTitle])

  return (
    <div
      ref={scrollRef}
      data-testid="build-doc-scroll"
      className={`weft-paper relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto scroll-pb-40 ${
        surface === 'surface' ? 'bg-[var(--bg-surface)]' : 'bg-[var(--bg-canvas)]'
      }`}
    >
      <div
        role="group"
        aria-label={mt('stats.progressAria')}
        className="pointer-events-none sticky top-0 z-20 h-[2px] w-full shrink-0 bg-transparent"
      >
        <div
          ref={progressBarRef}
          data-testid="doc-reading-progress"
          className="h-full origin-left bg-[var(--signal)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)]"
          style={{ transform: 'scaleX(0)' }}
        />
      </div>
      {header && (
        <div ref={headerRef} data-testid="build-doc-header" className="shrink-0">
          {header}
        </div>
      )}
      <div className="weft-doc-page at-card at-bound at-stack flex min-w-0 flex-1 flex-col">
        {children}
      </div>
    </div>
  )
}
