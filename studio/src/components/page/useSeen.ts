import { useEffect, useState, type RefObject } from 'react'

/** True from the moment something first comes near the window. For what is dear to load. */
export function useSeen(ref: RefObject<Element | null>, margin = '400px'): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (seen || !el) return
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true)
    }, { rootMargin: margin })
    watch.observe(el)
    return () => watch.disconnect()
  }, [ref, seen, margin])
  return seen
}
