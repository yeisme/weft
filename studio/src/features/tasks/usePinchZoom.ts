import { useEffect, useRef, type RefObject } from 'react'
import type { CanvasViewport } from './canvasHelpers'
import { zoomAt } from './canvasZoom'

/** Two fingers hold the board: what is under them stays under them. `onStart` lets go of whatever one finger had begun. */
export function usePinchZoom(stageRef: RefObject<HTMLElement | null>, setViewport: (next: (view: CanvasViewport) => CanvasViewport) => void, onStart: () => void) {
  const begin = useRef(onStart)
  useEffect(() => { begin.current = onStart })
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const fingers = new Map<number, { x: number; y: number }>()
    let last: { apart: number; x: number; y: number } | null = null
    const measure = () => {
      const [a, b] = [...fingers.values()]
      return { apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (fingers.size !== 2) return
      last = measure()
      e.stopPropagation()
      begin.current()
    }
    const move = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (!last || fingers.size !== 2) return
      e.stopPropagation()
      const from = last
      const to = measure()
      last = to
      const box = el.getBoundingClientRect()
      setViewport((view) => zoomAt(view, view.zoom * (to.apart / from.apart), from.x - box.left, from.y - box.top, to.x - from.x, to.y - from.y))
    }
    const up = (e: PointerEvent) => {
      if (fingers.delete(e.pointerId)) last = null
    }
    el.addEventListener('pointerdown', down, true)
    el.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      el.removeEventListener('pointerdown', down, true)
      el.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [setViewport, stageRef])
}
