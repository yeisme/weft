import { describe, expect, it } from 'vitest'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { PAPER_SWATCHES } from '../../design/swatches'
import {
  CANVAS_COLOR_CYCLE,
  CANVAS_FRAME_GUTTER,
  CANVAS_FRAME_HEADER,
  CANVAS_FRAME_INSET,
  CANVAS_GUIDE_TOLERANCE_PX,
  CANVAS_NOTE_COLORS,
  CANVAS_SNAP_PX,
  canvasTint,
  cycleCanvasColor,
  frameContains,
  resolveNoteColor,
  resolveNoteSwatch,
  withFrameChildren,
} from './canvasHelpers'
import { arrangeInsideFrame, computeArrangeLayout, frameOwnership } from './canvasArrange'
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

describe('M18 #34 paper sticky identity colors & frame grouping', () => {
  it('maps legacy hues to swatch ids at render time without rewriting stored data', () => {
    expect(resolveNoteColor('blue', 'note')).toBe('mist')
    expect(resolveNoteColor('amber', 'note')).toBe('ochre')
    expect(resolveNoteColor('rose', 'note')).toBe('terracotta')
    expect(resolveNoteColor('cream', 'note')).toBe('ochre')
    expect(resolveNoteColor('clay', 'note')).toBe('terracotta')
    expect(resolveNoteColor('sage', 'note')).toBe('sage')
    expect(resolveNoteColor(undefined, 'note')).toBe('ochre')
    expect(resolveNoteColor(undefined, 'task')).toBeNull()
    expect(resolveNoteColor('#2563eb')).toBeNull()
    // Any `swatches.ts` id is honored as-is so future palette entries keep working.
    expect(resolveNoteColor('wisteria', 'note')).toBe('wisteria')
  })

  it('cycles through neutral + the four identity swatches and writes only swatch ids', () => {
    expect([...CANVAS_COLOR_CYCLE]).toEqual(['', ...CANVAS_NOTE_COLORS])
    expect(cycleCanvasColor(undefined, 'note')).toBe('sage') // ochre → sage
    expect(cycleCanvasColor('amber', 'note')).toBe('sage') // legacy amber ≡ ochre
    expect(cycleCanvasColor('blue')).toBe('terracotta') // legacy blue ≡ mist → terracotta
    expect(cycleCanvasColor('terracotta')).toBe('')
    const swatchIds = PAPER_SWATCHES.map((s) => s.id)
    expect(CANVAS_COLOR_CYCLE.every((c) => c === '' || swatchIds.includes(c))).toBe(true)
  })

  it('derives note tints from PAPER_SWATCHES hexes, never semantic --ok/--signal/--danger', () => {
    for (const id of CANVAS_NOTE_COLORS) {
      const swatch = PAPER_SWATCHES.find((s) => s.id === id)!
      const tint = canvasTint(id, 'note')
      expect(tint.swatch?.id).toBe(id)
      expect(tint.dot).toBe(swatch.hex)
      expect(tint.surface).toContain(swatch.hex)
      expect(tint.border).toContain(swatch.hex)
      for (const forbidden of ['--ok', '--signal', '--danger', '--star']) {
        expect(tint.surface).not.toContain(forbidden)
        expect(tint.border).not.toContain(forbidden)
        expect(tint.dot).not.toContain(forbidden)
      }
    }
    // Legacy stored values resolve through the same swatch table, so themes cannot recolor them.
    expect(canvasTint('amber', 'note').dot).toBe(resolveNoteSwatch('ochre')!.hex)
    expect(canvasTint(undefined, 'task').surface).toBe('var(--bg-surface)')
    expect(canvasTint(undefined, 'task').swatch).toBeNull()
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

describe('Phase 3A #1 one coordinate system', () => {
  it('shares a single spacing constant across the dot lattice, snapping and the guides', () => {
    expect(CANVAS_SNAP_PX).toBe(16)
    // Dot lattice steps are integer multiples of the one spacing constant.
    for (const zoom of [0.35, 0.5, 0.75, 1, 1.5, 2]) {
      expect(latticeWorldStep(zoom) % CANVAS_SNAP_PX).toBe(0)
      expect(computeDotLattice(zoom).screenStep).toBe(
        computeDotLattice(zoom).worldStep * zoom,
      )
    }
    // The guide tolerance is derived from the same grid step, not a second magic number.
    expect(CANVAS_GUIDE_TOLERANCE_PX).toBe((CANVAS_SNAP_PX * 3) / 8)
    expect(SNAP_TOLERANCE_SCREEN_PX).toBe(CANVAS_GUIDE_TOLERANCE_PX)
    // Frame insets/gutters are half-grid multiples of the same constant.
    const half = CANVAS_SNAP_PX / 2
    expect(CANVAS_FRAME_INSET % half).toBe(0)
    expect(CANVAS_FRAME_GUTTER % CANVAS_SNAP_PX).toBe(0)
    expect(CANVAS_FRAME_HEADER % half).toBe(0)
    expect(CANVAS_FRAME_INSET).toBeGreaterThan(CANVAS_FRAME_GUTTER)
  })

  it('pins the grid gradient to the same 16px lattice the snapper uses', () => {
    const style = canvasGridStyle({ x: 0, y: 0, zoom: 1 })
    expect(style.backgroundSize).toContain(`${CANVAS_SNAP_PX}px ${CANVAS_SNAP_PX}px`)
  })
})

describe('Phase 3A #5 frames carry their contents through auto-arrange', () => {
  const frame = node({ id: 'f', kind: 'frame', x: 0, y: 0, w: 520, h: 420 })
  const childA = node({ id: 'a', x: 40, y: 60, w: 240, h: 150 })
  const childB = node({ id: 'b', x: 200, y: 260, w: 240, h: 150 })
  const orphan = node({ id: 'o', x: 900, y: 40, w: 240, h: 150 })

  it('maps children to their innermost frame', () => {
    const owner = frameOwnership([frame, childA, childB, orphan])
    expect(owner.get('a')?.id).toBe('f')
    expect(owner.get('b')?.id).toBe('f')
    expect(owner.has('o')).toBe(false)
    expect(owner.has('f')).toBe(false)
  })

  it('packs contained nodes inside the frame and grows it instead of spilling', () => {
    const narrow = node({ id: 'f', kind: 'frame', x: 0, y: 0, w: 300, h: 200 })
    const { items, framePatch } = arrangeInsideFrame(narrow, [childA, childB])
    expect(items).toHaveLength(2)
    for (const item of items) {
      expect(item.x!).toBeGreaterThanOrEqual(narrow.x + CANVAS_FRAME_INSET)
      expect(item.x! + 240).toBeLessThanOrEqual((framePatch?.w ?? narrow.w) - CANVAS_FRAME_INSET + 1)
    }
    expect(framePatch).not.toBeNull()
    expect(framePatch!.w!).toBeGreaterThan(narrow.w)
  })

  it('keeps every contained node inside its frame after row-flow and column arrange', () => {
    for (const mode of ['row-flow', 'columns'] as const) {
      const items = computeArrangeLayout(mode, [frame, childA, childB, orphan])
      const byId = new Map(items.map((item) => [item.id, item]))
      const placedFrame = { ...frame, ...byId.get('f') }
      for (const id of ['a', 'b']) {
        const placed = byId.get(id)!
        expect(placed).toBeDefined()
        const moved = { ...(id === 'a' ? childA : childB), x: placed.x!, y: placed.y! }
        expect(frameContains(placedFrame, moved)).toBe(true)
      }
      expect(byId.get('o')).toBeDefined()
    }
  })

  it('still snaps every node (children included) onto the grid for snap-grid', () => {
    const items = computeArrangeLayout('snap-grid', [frame, childA, childB])
    for (const item of items) {
      expect(item.x! % CANVAS_SNAP_PX).toBe(0)
      expect(item.y! % CANVAS_SNAP_PX).toBe(0)
    }
  })
})

describe('Phase 3A #6 per-board viewport memory', () => {
  it('round-trips pan + zoom under the versioned per-board key and ignores junk', async () => {
    const store = await import('./canvasViewportStore')
    const key = store.canvasViewportStorageKey('board-x')
    expect(key).toBe(`${store.CANVAS_VIEWPORT_STORAGE_PREFIX}board-x`)
    expect(store.loadCanvasViewport('board-x')).toBeNull()

    store.saveCanvasViewport('board-x', { x: 120, y: -40, zoom: 1.5 })
    expect(store.loadCanvasViewport('board-x')).toEqual({ x: 120, y: -40, zoom: 1.5 })
    expect(store.loadCanvasViewport('board-y')).toBeNull()

    localStorage.setItem(key, JSON.stringify({ v: 2, viewport: { x: 1, y: 1, zoom: 1 } }))
    expect(store.loadCanvasViewport('board-x')).toBeNull()

    localStorage.setItem(key, '{not json')
    expect(store.loadCanvasViewport('board-x')).toBeNull()

    store.saveCanvasViewport('board-x', { x: 0, y: 0, zoom: 99 })
    expect(store.loadCanvasViewport('board-x')?.zoom).toBe(2)

    store.clearCanvasViewport('board-x')
    expect(store.loadCanvasViewport('board-x')).toBeNull()
  })
})
