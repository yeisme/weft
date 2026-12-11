/**
 * #32 Visual line diff — a compact Myers O((N+M)D) LCS over lines, computed client-side.
 * Pure functions, zero dependencies. Documents beyond `MAX_DIFF_LINES` on either side fall back
 * to the order-insensitive summary so the UI never blocks on a huge paste.
 */
export type DiffLineKind = 'added' | 'removed' | 'unchanged' | 'context'

/** #32 drawer-level toggle: rendered markdown preview vs. visual line diff. */
export type RevisionView = 'rendered' | 'diff'

export interface DiffLine {
  kind: DiffLineKind
  text: string
  /** 1-based line number in the new document, `null` for removals. */
  newNo: number | null
  /** 1-based line number in the old document, `null` for additions. */
  oldNo: number | null
}

export interface LineDiffResult {
  lines: DiffLine[]
  added: number
  removed: number
  /** Total non-blank lines in the new document (matches the summary's `total`). */
  total: number
  /** `true` when either side exceeded the cap and `lines` is empty. */
  truncated: boolean
}

export const MAX_DIFF_LINES = 2000

function splitLines(doc: string): string[] {
  // An empty document has no lines (not one blank line), so empty → text is a pure insertion.
  return doc === '' ? [] : doc.replace(/\r\n/g, '\n').split('\n')
}

/**
 * Longest-common-subsequence table (Myers). Returns the LCS length matrix over `0..n` × `0..m`
 * so callers can backtrace once; both inputs are already capped.
 */
function lcsTable(a: readonly string[], b: readonly string[]): Int32Array {
  const n = a.length
  const m = b.length
  // Uint32 would be safer for >65k lines but the cap keeps this well inside Int32.
  const table = new Int32Array((n + 1) * (m + 1))
  for (let i = 1; i <= n; i += 1) {
    const ai = a[i - 1]
    const row = i * (m + 1)
    const prev = row - (m + 1)
    for (let j = 1; j <= m; j += 1) {
      table[row + j] = ai === b[j - 1] ? table[prev + j - 1] + 1 : Math.max(table[prev + j], table[row + j - 1])
    }
  }
  return table
}

function backtrace(a: readonly string[], b: readonly string[], table: Int32Array): DiffLine[] {
  const m = b.length
  const out: DiffLine[] = []
  let i = a.length
  let j = b.length
  while (i > 0 && j > 0) {
    const up = table[(i - 1) * (m + 1) + j]
    const left = table[i * (m + 1) + (j - 1)]
    if (a[i - 1] === b[j - 1]) {
      out.push({ kind: 'unchanged', text: a[i - 1], oldNo: i, newNo: j })
      i -= 1
      j -= 1
    } else if (up > left) {
      out.push({ kind: 'removed', text: a[i - 1], oldNo: i, newNo: null })
      i -= 1
    } else if (left > up) {
      out.push({ kind: 'added', text: b[j - 1], oldNo: null, newNo: j })
      j -= 1
    } else {
      // Tie: walk back over the *new* line first so that after the final reverse the old
      // (removed) line is listed before the new (added) one — the unified-diff reading order.
      out.push({ kind: 'added', text: b[j - 1], oldNo: null, newNo: j })
      j -= 1
    }
  }
  while (i > 0) {
    out.push({ kind: 'removed', text: a[i - 1], oldNo: i, newNo: null })
    i -= 1
  }
  while (j > 0) {
    out.push({ kind: 'added', text: b[j - 1], oldNo: null, newNo: j })
    j -= 1
  }
  return out.reverse()
}

/** Counts non-blank lines — the same accounting the summary uses for `total`. */
export function countContentLines(doc: string): number {
  let total = 0
  for (const line of splitLines(doc)) if (line.trim() !== '') total += 1
  return total
}

/**
 * Order-sensitive line diff from `from` (current) → `to` (revision). Lines that are identical
 * and in the same relative order are `unchanged`; everything else is `added` or `removed`.
 */
export function diffLines(from: string, to: string): LineDiffResult {
  const a = splitLines(from)
  const b = splitLines(to)
  const total = countContentLines(to)
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return { lines: [], added: 0, removed: 0, total, truncated: true }
  }
  const lines = backtrace(a, b, lcsTable(a, b))
  let added = 0
  let removed = 0
  for (const line of lines) {
    if (line.kind === 'added') added += 1
    else if (line.kind === 'removed') removed += 1
  }
  return { lines, added, removed, total, truncated: false }
}

/** Collapse runs of unchanged lines into `{kind:'context'}` markers, keeping ±N lines of context. */
export function compressDiff(lines: readonly DiffLine[], context = 2): DiffLine[] {
  if (lines.length <= context * 4 + 2) return [...lines]
  const out: DiffLine[] = []
  let run: DiffLine[] = []
  const flush = () => {
    if (run.length === 0) return
    if (run.length <= context * 2 + 1) out.push(...run)
    else {
      out.push(...run.slice(0, context))
      const first = run[context]
      const last = run[run.length - context - 1]
      out.push({ kind: 'context', text: `… ${run.length - context * 2} …`, oldNo: first.oldNo, newNo: last.newNo })
      out.push(...run.slice(run.length - context))
    }
    run = []
  }
  for (const line of lines) {
    if (line.kind === 'unchanged') run.push(line)
    else {
      flush()
      out.push(line)
    }
  }
  flush()
  return out
}
