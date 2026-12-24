import { useLayoutEffect, type RefObject } from 'react'

/** Below the box, between it and what stands above it, and the row of chips that lies on its upper edge. */
const AIR = 25
const CHIPS = 33

/**
 * Tells the docks how much room the floating composer takes at the bottom of the stage. It grows with the text and carries
 * chips on its upper edge, so a fixed distance would sooner or later put one on top of the other.
 */
export function useComposerClearance(boxRef: RefObject<HTMLElement | null>, chips: boolean, shown: boolean) {
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box || !shown) return
    const root = document.documentElement
    const publish = () => root.style.setProperty('--composer-clear', `${box.offsetHeight + AIR + (chips ? CHIPS : 0)}px`)
    publish()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish)
    watch?.observe(box)
    return () => { watch?.disconnect(); root.style.removeProperty('--composer-clear') }
  }, [boxRef, chips, shown])
}
