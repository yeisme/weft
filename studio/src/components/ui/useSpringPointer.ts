import { useEffect, useLayoutEffect, useRef } from 'react'

export const MAX_PAPER_TILT_DEG = 12

export interface SpringPointerConfig {
  stiffness: number
  damping: number
  maxTiltDeg: number
  velocityScale: number
  maxLagPx: number
}

export const DEFAULT_SPRING_CONFIG: SpringPointerConfig = {
  stiffness: 290,
  damping: 26,
  maxTiltDeg: MAX_PAPER_TILT_DEG,
  velocityScale: 0.011,
  maxLagPx: 14,
}

export interface SpringPointerState {
  x: number
  y: number
  vx: number
  vy: number
  tiltDeg: number
  lagX: number
  lagY: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function createSpringPointerState(x: number, y: number): SpringPointerState {
  return { x, y, vx: 0, vy: 0, tiltDeg: 0, lagX: 0, lagY: 0 }
}

/**
 * Pure critically/lightly damped spring step for tactile pointer following.
 * Clamps velocity-coupled tilt to `[-maxTiltDeg, +maxTiltDeg]` and trailing card lag.
 */
export function stepSpringPointer(
  prev: SpringPointerState,
  targetX: number,
  targetY: number,
  dtMs: number,
  reducedMotion = false,
  config: SpringPointerConfig = DEFAULT_SPRING_CONFIG,
): SpringPointerState {
  if (reducedMotion) {
    return { x: targetX, y: targetY, vx: 0, vy: 0, tiltDeg: 0, lagX: 0, lagY: 0 }
  }
  const dt = Math.min(Math.max(dtMs, 1), 40) / 1000
  const ax = (targetX - prev.x) * config.stiffness - prev.vx * config.damping
  const ay = (targetY - prev.y) * config.stiffness - prev.vy * config.damping
  const vx = prev.vx + ax * dt
  const vy = prev.vy + ay * dt
  const x = prev.x + vx * dt
  const y = prev.y + vy * dt

  const desiredTilt = clamp(vx * config.velocityScale, -config.maxTiltDeg, config.maxTiltDeg)
  const tiltBlend = Math.min(1, dt * 18)
  const tiltDeg = prev.tiltDeg + (desiredTilt - prev.tiltDeg) * tiltBlend
  const lagX = clamp(-vx * 0.013, -config.maxLagPx, config.maxLagPx)
  const lagY = clamp(-vy * 0.011, -config.maxLagPx * 0.75, config.maxLagPx * 0.75)

  return { x, y, vx, vy, tiltDeg, lagX, lagY }
}

export function isSpringSettled(
  state: SpringPointerState,
  targetX: number,
  targetY: number,
): boolean {
  return (
    Math.abs(targetX - state.x) < 0.35 &&
    Math.abs(targetY - state.y) < 0.35 &&
    Math.abs(state.vx) < 2 &&
    Math.abs(state.vy) < 2 &&
    Math.abs(state.tiltDeg) < 0.12
  )
}

export interface UseSpringPointerOptions {
  active: boolean
  initialX: number
  initialY: number
  reducedMotion?: boolean
  onFrame: (sample: SpringPointerState) => void
  onPointerTarget?: (target: EventTarget | null) => void
}

/**
 * Tracks live pointer/dragover coordinates with zero-dependency damped spring motion.
 * Writes directly via `onFrame` on RAF to keep 60fps drag smooth with zero React re-renders.
 */
export function useSpringPointer({
  active,
  initialX,
  initialY,
  reducedMotion = false,
  onFrame,
  onPointerTarget,
}: UseSpringPointerOptions): void {
  const onFrameRef = useRef(onFrame)
  const onTargetRef = useRef(onPointerTarget)

  useLayoutEffect(() => {
    onFrameRef.current = onFrame
    onTargetRef.current = onPointerTarget
  }, [onFrame, onPointerTarget])

  useEffect(() => {
    if (!active || typeof window === 'undefined') return

    let state = createSpringPointerState(initialX, initialY)
    let targetX = initialX
    let targetY = initialY
    let rafId: number | null = null
    let lastTs = performance.now()

    onFrameRef.current(state)

    const tick = (now: number) => {
      const dtMs = now - lastTs
      lastTs = now
      state = stepSpringPointer(state, targetX, targetY, dtMs, reducedMotion)
      onFrameRef.current(state)
      if (!reducedMotion && !isSpringSettled(state, targetX, targetY)) {
        rafId = requestAnimationFrame(tick)
      } else {
        state = { x: targetX, y: targetY, vx: 0, vy: 0, tiltDeg: 0, lagX: 0, lagY: 0 }
        onFrameRef.current(state)
        rafId = null
      }
    }

    const pushTarget = (clientX: number, clientY: number, evtTarget: EventTarget | null) => {
      // Chromium emits a terminal (0, 0) coordinate on dragend; ignore it.
      if (clientX === 0 && clientY === 0) return
      targetX = clientX
      targetY = clientY
      onTargetRef.current?.(evtTarget)
      if (reducedMotion) {
        state = createSpringPointerState(targetX, targetY)
        onFrameRef.current(state)
        return
      }
      if (rafId === null) {
        lastTs = performance.now()
        rafId = requestAnimationFrame(tick)
      }
    }

    const onDragOver = (e: DragEvent) => pushTarget(e.clientX, e.clientY, e.target)
    const onPointerMove = (e: PointerEvent) => pushTarget(e.clientX, e.clientY, e.target)

    window.addEventListener('dragover', onDragOver, true)
    window.addEventListener('pointermove', onPointerMove, { passive: true })

    return () => {
      window.removeEventListener('dragover', onDragOver, true)
      window.removeEventListener('pointermove', onPointerMove)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [active, initialX, initialY, reducedMotion])
}
