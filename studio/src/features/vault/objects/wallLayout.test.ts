import { describe, expect, it } from 'vitest'
import { layoutWall, middleOf, rowAt, stepRow } from './wallLayout'

function rowWidths(ratios: readonly number[], row: { from: number; to: number; height: number }, gap: number) {
  return ratios.slice(row.from, row.to).reduce((sum, ratio) => sum + ratio * row.height, 0) + gap * (row.to - row.from - 1)
}

describe('wall layout', () => {
  it('keeps every object once and makes each row fill the wall', () => {
    const ratios = [0.7, 1.2, 2.4, 0.8, 1.6, 0.55]
    const result = layoutWall(ratios, 960, 220, 20)

    expect(result.rows.at(-1)?.to).toBe(ratios.length)
    expect(result.rows.flatMap((row) => Array.from({ length: row.to - row.from }, (_, i) => row.from + i))).toEqual([0, 1, 2, 3, 4, 5])
    expect(result.rows.slice(0, -1).every((row) => Math.abs(rowWidths(ratios, row, 20) - 960) < 0.001)).toBe(true)
    expect(rowWidths(ratios, result.rows.at(-1)!, 20)).toBeLessThanOrEqual(960)
    expect(result.rows.slice(0, -1).every((row) => Math.abs(row.height - 220) < 80)).toBe(true)
  })

  it('handles a wide object, a lonely last object, and no objects', () => {
    const wide = layoutWall([8], 960, 220, 20)
    const lonely = layoutWall([1, 1, 1], 960, 220, 20)

    expect(wide.rows).toEqual([{ from: 0, to: 1, top: 0, height: 120 }])
    expect(lonely.rows.at(-1)?.height).toBeLessThanOrEqual(220)
    expect(layoutWall([], 960, 220, 20)).toEqual({ rows: [], height: 0 })
  })

  it('finds rows at their edges and across the gap', () => {
    const rows = [
      { from: 0, to: 2, top: 0, height: 100 },
      { from: 2, to: 4, top: 120, height: 80 },
    ]

    expect(rowAt(rows, 0)).toBe(0)
    expect(rowAt(rows, 100)).toBe(0)
    expect(rowAt(rows, 101)).toBe(1)
    expect(rowAt(rows, 120)).toBe(1)
    expect(rowAt(rows, 200)).toBe(1)
  })

  it('places a middle from the left edge and stays at the wall edge', () => {
    const rows = [
      { from: 0, to: 2, top: 0, height: 100 },
      { from: 2, to: 4, top: 120, height: 80 },
    ]
    const ratios = [1, 2, 1, 3]

    expect(middleOf(rows, ratios, 10, 0)).toBe(50)
    expect(middleOf(rows, ratios, 10, 1)).toBe(210)
    expect(middleOf(rows, ratios, 10, 8)).toBe(0)
    expect(stepRow(rows, ratios, 10, 0, -1, 50)).toBe(0)
    expect(stepRow(rows, ratios, 10, 3, 1, 50)).toBe(3)
  })

  it('goes down three times and up three times along the same x', () => {
    const rows = [
      { from: 0, to: 2, top: 0, height: 100 },
      { from: 2, to: 4, top: 120, height: 80 },
      { from: 4, to: 6, top: 220, height: 120 },
      { from: 6, to: 8, top: 360, height: 90 },
    ]
    const ratios = [1, 1, 1, 1, 1, 1, 1, 1]
    let at = 0
    const x = middleOf(rows, ratios, 10, at)
    for (let i = 0; i < 3; i++) at = stepRow(rows, ratios, 10, at, 1, x)
    for (let i = 0; i < 3; i++) at = stepRow(rows, ratios, 10, at, -1, x)
    expect(at).toBe(0)
  })
})
