export interface WallRow {
  from: number
  to: number
  top: number
  height: number
}

/**
 * Justified rows. Every row is as wide as the wall and every object keeps its own proportions, so nothing is cropped to
 * fit a grid. `target` is the height rows aim for; the last row keeps it.
 */
export function layoutWall(ratios: readonly number[], width: number, target: number, gap: number, rowGap = gap) {
  const rows: WallRow[] = []
  let from = 0
  let sum = 0
  let top = 0
  const close = (to: number, height: number) => {
    rows.push({ from, to, top, height })
    top += height + rowGap
    from = to
    sum = 0
  }
  for (let i = 0; i < ratios.length; i++) {
    const count = i - from
    const wide = (width - gap * count) / (sum + ratios[i])
    if (count > 0 && wide < target) {
      // The row is full either with or without this object: take whichever comes closer to the height asked for.
      const narrow = (width - gap * (count - 1)) / sum
      if (narrow / target < target / wide) close(i, narrow)
    }
    sum += ratios[i]
    const height = (width - gap * (i - from)) / sum
    if (height <= target) close(i + 1, height)
  }
  if (from < ratios.length) close(ratios.length, Math.min(target, (width - gap * (ratios.length - from - 1)) / sum))
  return { rows, height: rows.length ? top - rowGap : 0 }
}

/** The first row that reaches below `y`. */
export function rowAt(rows: readonly WallRow[], y: number): number {
  let low = 0
  let high = rows.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    if (rows[mid].top + rows[mid].height < y) low = mid + 1
    else high = mid
  }
  return Math.max(0, low)
}

/** Where the middle of an object sits, measured from the left edge of the wall. */
export function middleOf(rows: readonly WallRow[], ratios: readonly number[], gap: number, at: number): number {
  const row = rows.find((r) => at >= r.from && at < r.to)
  if (!row) return 0
  let x = (ratios[at] * row.height) / 2
  for (let i = row.from; i < at; i++) x += ratios[i] * row.height + gap
  return x
}

/** The object above (-1) or below (1): in the next row, the one whose middle is closest to `x`. At the edge it stays. */
export function stepRow(rows: readonly WallRow[], ratios: readonly number[], gap: number, at: number, step: number, x: number): number {
  const next = rows[rows.findIndex((r) => at >= r.from && at < r.to) + step]
  if (!next) return at
  const off = (i: number) => Math.abs(middleOf(rows, ratios, gap, i) - x)
  let best = next.from
  for (let i = next.from + 1; i < next.to; i++) if (off(i) < off(best)) best = i
  return best
}
