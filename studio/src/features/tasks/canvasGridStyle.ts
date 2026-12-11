import { CANVAS_SNAP_PX } from './canvasHelpers'

/**
 * Zoom-stepped dot lattice (#33): dots land on the 16px snap grid so a snapped node edge always
 * sits on a dot. Screen spacing = 16 × zoom × m, where m is the smallest of {1, 2, 4} that keeps
 * the spacing ≥ 12px on screen. Every 4th lattice cell carries a 1.5px major dot.
 */
export const DOT_LATTICE_MIN_SCREEN_PX = 12
export const LATTICE_STEPS = [1, 2, 4] as const
export const MAJOR_DOT_EVERY = 4

export interface CanvasDotLattice {
  /** World-space step between two adjacent dots (always a multiple of the 16px snap grid). */
  worldStep: number
  /** Screen-space step between two adjacent dots. */
  screenStep: number
  /** Multiplier m ∈ {1, 2, 4}. */
  step: (typeof LATTICE_STEPS)[number]
  /** Screen step between two major dots (every 4th dot). */
  majorStep: number
}

export function latticeWorldStep(zoom: number): number {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  for (const m of LATTICE_STEPS) {
    if (CANVAS_SNAP_PX * z * m >= DOT_LATTICE_MIN_SCREEN_PX) return CANVAS_SNAP_PX * m
  }
  return CANVAS_SNAP_PX * LATTICE_STEPS[LATTICE_STEPS.length - 1]
}

export function computeDotLattice(zoom: number): CanvasDotLattice {
  const worldStep = latticeWorldStep(zoom)
  const screenStep = worldStep * zoom
  const step = (worldStep / CANVAS_SNAP_PX) as CanvasDotLattice['step']
  return { worldStep, screenStep, step, majorStep: screenStep * MAJOR_DOT_EVERY }
}

export interface CanvasViewportLike {
  x: number
  y: number
  zoom: number
}

/**
 * Two stacked radial-gradients: minor 1px `--line-strong` dots on the fine lattice and 1.5px
 * major dots every 4th cell. Background position follows the viewport so dots stay glued to
 * world coordinates while panning.
 */
export function canvasGridStyle(viewport: CanvasViewportLike): {
  backgroundImage: string
  backgroundSize: string
  backgroundPosition: string
} {
  const { screenStep, majorStep } = computeDotLattice(viewport.zoom)
  const minor = `radial-gradient(circle, var(--line-strong) 1px, transparent 1.2px)`
  const major = `radial-gradient(circle, var(--line-strong) 1.5px, transparent 1.8px)`
  return {
    backgroundImage: `${major}, ${minor}`,
    backgroundSize: `${majorStep}px ${majorStep}px, ${screenStep}px ${screenStep}px`,
    backgroundPosition: `${viewport.x}px ${viewport.y}px, ${viewport.x}px ${viewport.y}px`,
  }
}
