import { useLayoutEffect, useState, type RefObject } from 'react'
import { useUIStore } from '../../../state/ui'

/** The part of the window that belongs to the page: the stage, minus a drawer that lies over it. */
export function useStageArea(stageRef: RefObject<HTMLElement | null>) {
  const [area, setArea] = useState({ left: 0, width: typeof window === 'undefined' ? 1280 : window.innerWidth })
  const drawer = useUIStore((s) => `${s.rightDrawerMode}:${s.inspectorOpen}:${s.rightDrawerWidth}:${s.rightDrawerPeeking}`)
  useLayoutEffect(() => {
    const stage = stageRef.current
    const measure = () => {
      const box = stage?.getBoundingClientRect()
      const cover = document.querySelector('[data-testid="right-inspector"][data-overlay]')?.getBoundingClientRect()
      const left = box?.left ?? 0
      const right = Math.min(box?.right || window.innerWidth, cover?.left ?? Infinity)
      setArea((was) => (was.left === left && was.width === right - left ? was : { left, width: right - left }))
    }
    measure()
    const watch = stage && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (stage) watch?.observe(stage)
    window.addEventListener('resize', measure)
    return () => { watch?.disconnect(); window.removeEventListener('resize', measure) }
  }, [drawer, stageRef])
  return area
}
