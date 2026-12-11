import { describe, expect, it } from 'vitest'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import {
  CANVAS_COLOR_CYCLE,
  CANVAS_NOTE_COLORS,
  canvasTintBgOverlay,
  canvasTintClasses,
  cycleCanvasColor,
  frameContains,
  resolveNoteColor,
  withFrameChildren,
} from './canvasHelpers'
import { computeDotLattice, latticeWorldStep, canvasGridStyle } from './canvasGridStyle'
import { computeSmartGuides, SNAP_TOLERANCE_SCREEN_PX } from './smartGuides'

function node(partial: Partial<CanvasNodeDTO> & { id: string }): CanvasNodeDTO {
  return {
    board_id: 'b',
    kind: 'note',
    title: '',
    x: 0,
    y: 0,
    w: 260,
    h: 150,
    z_index: 1,
    created_at: '',
    updated_at: '',
    ...partial,
  }
}

describe('M18 #33 zoom-stepped dot lattice', () => {
  it('keeps the lattice on the 16px snap grid with m ∈ {1,2,4} and ≥ 12px on screen', () => {
    expect(latticeWorldStep(1)).toBe(16) // 16px ≥ 12
    expect(latticeWorldStep(0.5)).toBe(32) // 16·0.5 = 8 < 12 → m=2 → 16px
    expect(latticeWorldStep(0.35)).toBe(64) // 16·0.35 = 5.6, ·2 = 11.2 < 12 → m=4 → 22.4px
    expect(latticeWorldStep(2)).toBe(16)
    for (const zoom of [0.35, 0.5, 0.75, 1, 1.3, 2]) {
      const lattice = computeDotLattice(zoom)
      expect(lattice.worldStep % 16).toBe(0)
      expect(lattice.screenStep).toBeGreaterThanOrEqual(12)
      expect(lattice.majorStep).toBeCloseTo(lattice.screenStep * 4)
    }
  })

  it('layer two radial gradients (major every 4 cells + minor) pinned to the viewport', () => {
    const style = canvasGridStyle({ x: 10, y: 20, zoom: 1 })
    expect(style.backgroundImage).toContain('var(--line-strong)')
    expect(style.backgroundImage.split('radial-gradient').length - 1).toBe(2)
    expect(style.backgroundSize).toBe('64px 64px, 16px 16px')
    expect(style.backgroundPosition).toBe('10px 20px, 10px 20px')
  })
})

describe('M18 #33 magnetic smart guides', () => {
  it('snaps a dragged card onto another card left edge within 6 screen px', () => {
    const moving = node({ id: 'a', x: 100, y: 100 })
    const stat = node({ id: 'b', x: 300, y: 140 })
    // raw dx puts a.x at 296 → 4 world px (= 4 screen px at zoom 1) from 300
    const r = computeSmartGuides([moving], [stat], 196, 0, 1)
    expect(r.dx).toBe(4)
    expect(r.dy).toBe(0)
    expect(r.guides).toEqual([expect.objectContaining({ axis: 'x', pos: 300 })])
  })

  it('does not snap beyond the tolerance (screen px scaled by zoom)', () => {
    const moving = node({ id: 'a', x: 100, y: 100 })
    const stat = node({ id: 'b', x: 300, y: 140 })
    const tooFar = SNAP_TOLERANCE_SCREEN_PX + 1
    const r = computeSmartGuides([moving], [stat], 200 - tooFar, 0, 1)
    expect(r.guides).toEqual([])
    // at zoom 0.5 the tolerance doubles in world units, so the same world distance snaps
    const r2 = computeSmartGuides([moving], [stat], 200 - tooFar, 0, 0.5)
    expect(r2.guides.length).toBe(1)
  })

  it('ignores other moving nodes as snap targets and picks the closest edge', () => {
    const a = node({ id: 'a', x: 0, y: 0 })
    const b = node({ id: 'b', x: 50, y: 0 })
    const target = node({ id: 't', x: 1000, y: 300 })
    const r = computeSmartGuides([a, b], [a, b, target], 998, 0, 1)
    // a would be at 998 (2px from 1000) → snaps +2; b at 1048 is 48px away so a wins
    expect(r.dx).toBe(2)
    expect(r.dy).toBe(0)
  })
})

describe('M18 #34 paper sticky tokens & frame grouping', () => {
  it('maps legacy colors at render time without rewriting stored data', () => {
    expect(resolveNoteColor('blue', 'note')).toBe('mist')
    expect(resolveNoteColor('amber', 'note')).toBe('cream')
    expect(resolveNoteColor('rose', 'note')).toBe('clay')
    expect(resolveNoteColor('sage', 'note')).toBe('sage')
    expect(resolveNoteColor(undefined, 'note')).toBe('cream')
    expect(resolveNoteColor(undefined, 'task')).toBeNull()
    expect(resolveNoteColor('#2563eb')).toBeNull()
  })

  it('cycles through neutral + the four paper tokens and writes only new values', () => {
    expect([...CANVAS_COLOR_CYCLE]).toEqual(['', ...CANVAS_NOTE_COLORS])
    expect(cycleCanvasColor(undefined, 'note')).toBe('sage') // cream → sage
    expect(cycleCanvasColor('amber', 'note')).toBe('sage') // legacy amber ≡ cream
    expect(cycleCanvasColor('blue')).toBe('clay') // legacy blue ≡ mist → clay
    expect(cycleCanvasColor('clay')).toBe('')
    expect(CANVAS_COLOR_CYCLE.every((c) => !['blue', 'amber', 'rose'].includes(c))).toBe(true)
  })

  it('resolves note tints to the --note-* tokens (never semantic --signal/--ok/--star/--danger)', () => {
    for (const c of CANVAS_NOTE_COLORS) {
      const t = canvasTintClasses(c, 'note')
      expect(t.surface).toBe(`bg-[var(--note-${c})]`)
      expect(t.border).toBe(`border-[var(--note-${c}-line)]`)
      expect(canvasTintBgOverlay(c, 'note')).toBe(`var(--note-${c})`)
    }
    expect(canvasTintClasses(undefined, 'task').surface).toBe('bg-[var(--bg-surface)]')
  })

  it('treats a node as inside a frame when its centre lies within the frame rect', () => {
    const frame = node({ id: 'f', kind: 'frame', x: 0, y: 0, w: 500, h: 400 })
    const inside = node({ id: 'in', x: 100, y: 100, w: 260, h: 150 })
    const straddling = node({ id: 'st', x: 400, y: 100, w: 260, h: 150 }) // centre 530 > 500 → out
    const outside = node({ id: 'out', x: 600, y: 600 })
    expect(frameContains(frame, inside)).toBe(true)
    expect(frameContains(frame, straddling)).toBe(false)
    expect(frameContains(frame, outside)).toBe(false)
    expect(frameContains(frame, frame)).toBe(false)
  })

  it('expands a frame selection with its children so one move/undo carries everything', () => {
    const frame = node({ id: 'f', kind: 'frame', x: 0, y: 0, w: 500, h: 400 })
    const child = node({ id: 'c', x: 40, y: 40 })
    const grandchildFrame = node({ id: 'f2', kind: 'frame', x: 60, y: 60, w: 200, h: 200 })
    const nested = node({ id: 'n', x: 80, y: 80 })
    const far = node({ id: 'far', x: 900, y: 900 })
    const ids = withFrameChildren([frame, child, grandchildFrame, nested, far], new Set(['f'])).map(
      (i) => i.id,
    )
    expect(ids).toEqual(['f', 'c', 'f2', 'n'])
    expect(withFrameChildren([frame, child, far], new Set(['c'])).map((i) => i.id)).toEqual(['c'])
  })
})
