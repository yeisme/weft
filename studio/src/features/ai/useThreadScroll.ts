import { useLayoutEffect, useRef, useState } from 'react'

/**
 * Scroll only the thread, never the document or a Quick Look behind it. It keeps to the end while words come in. A report
 * comes all at once and is read from its beginning: `startId` names it, and `data-starts` marks where it begins.
 */
export function useThreadScroll(sessionId: string | null, comparisonId: string | null, revision: string, startId: string | null = null) {
  const viewport = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const start = useRef<number | null>(null)
  const [reading, setReading] = useState<string | null>(null)
  const jump = () => {
    const area = viewport.current
    if (area) area.scrollTop = area.scrollHeight
    follow.current = true
    setReading(null)
  }

  useLayoutEffect(() => {
    const area = viewport.current
    if (!area) return
    follow.current = !comparisonId
    area.scrollTop = comparisonId ? 0 : area.scrollHeight
    // Track dynamic images and card expansion while still pinned to the end.
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (follow.current && !area.contains(document.activeElement)) area.scrollTop = area.scrollHeight
    })
    const content = area.firstElementChild
    if (content) observer.observe(content)
    return () => observer.disconnect()
  }, [sessionId, comparisonId])

  useLayoutEffect(() => {
    const area = viewport.current
    if (area && !comparisonId && follow.current) area.scrollTop = area.scrollHeight
  }, [comparisonId, revision])

  useLayoutEffect(() => {
    start.current = null
    const area = viewport.current
    const first = startId ? area?.querySelector(`[data-starts="${CSS.escape(startId)}"]`) : null
    if (!area || !first) return
    follow.current = false
    area.scrollTop += first.getBoundingClientRect().top - area.getBoundingClientRect().top - 8
    start.current = area.scrollTop
  }, [sessionId, startId])

  const onScroll = () => {
    const area = viewport.current
    if (!area) return
    const near = area.scrollHeight - area.scrollTop - area.clientHeight <= 32
    follow.current = near
    // At the beginning of the newest report nothing newer is missed.
    setReading(near || Math.abs(area.scrollTop - (start.current ?? -9)) < 4 ? null : sessionId)
  }
  return { viewport, onScroll, jump, away: Boolean(reading && reading === sessionId && !comparisonId) }
}
