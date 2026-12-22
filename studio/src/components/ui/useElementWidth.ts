import { useLayoutEffect, useState } from 'react'

/**
 * Tracks an element's rendered width (px) with a ResizeObserver, for layout decisions CSS container
 * queries cannot express (which panes exist, which collapse into sheets). The element is attached
 * through a callback ref so the hook also works when the element mounts after an early-return
 * loading state.
 *
 * Until the first measurement the width is `window.innerWidth` (the same fallback `useDockStack`
 * uses), and it stays there where there is no layout (SSR, jsdom) or no ResizeObserver.
 */
export function useElementWidth<T extends HTMLElement = HTMLElement>(): [(node: T | null) => void, number] {
  const [node, setNode] = useState<T | null>(null)
  const [width, setWidth] = useState<number>(() => (typeof window === 'undefined' ? 1280 : window.innerWidth))

  useLayoutEffect(() => {
    if (!node) return
    const apply = (next: number) => {
      if (!(next > 0)) return
      const rounded = Math.round(next)
      setWidth((prev) => (prev === rounded ? prev : rounded))
    }
    apply(node.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1]
      apply(entry ? entry.contentRect.width : node.getBoundingClientRect().width)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])

  return [setNode, width]
}
