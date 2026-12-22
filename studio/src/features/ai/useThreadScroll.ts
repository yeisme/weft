import { useLayoutEffect, useRef, useState } from 'react'

/** Scroll only the thread, never the document or a Quick Look behind it. */
export function useThreadScroll(sessionId: string | null, comparisonId: string | null, revision: string) {
  const viewport = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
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

  const onScroll = () => {
    const area = viewport.current
    if (!area) return
    const near = area.scrollHeight - area.scrollTop - area.clientHeight <= 32
    follow.current = near
    setReading(near ? null : sessionId)
  }
  return { viewport, onScroll, jump, away: Boolean(reading && reading === sessionId && !comparisonId) }
}
