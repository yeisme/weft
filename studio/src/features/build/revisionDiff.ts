import { diffLines as myersDiffLines, diffWordsWithSpace as myersDiffWords } from 'diff'

/**
 * #32 Visual line diff — Myers diff over lines & inline word spans powered by `diff`.
 * Documents beyond `MAX_DIFF_LINES` on either side fall back to the order-insensitive summary
 * so the UI never blocks on a huge paste.
 */
export type DiffLineKind = 'added' | 'removed' | 'unchanged' | 'context'

export interface WordSpan {
  kind: 'added' | 'removed' | 'unchanged'
  text: string
}

export interface DiffLine {
  kind: DiffLineKind
  text: string
  /** 1-based line number in the new document, `null` for removals. */
  newNo: number | null
  /** 1-based line number in the old document, `null` for additions. */
  oldNo: number | null
  /** Optional inline word-level diff spans when paired with an adjacent removed/added line. */
  wordSpans?: WordSpan[]
  paired?: boolean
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
  return doc === '' ? [] : doc.replace(/\r\n/g, '\n').split('\n')
}

/** Counts non-blank lines — the same accounting the summary uses for `total`. */
export function countContentLines(doc: string): number {
  let total = 0
  for (const line of splitLines(doc)) if (line.trim() !== '') total += 1
  return total
}

/** Computes inline word-level diff spans between two single-line strings. */
export function diffLineWords(oldLine: string, newLine: string): {
  removedSpans: WordSpan[]
  addedSpans: WordSpan[]
} {
  // A single pasted or generated line can be much larger than the rest of the document.
  const parts = oldLine.length + newLine.length <= 8192
    ? myersDiffWords(oldLine, newLine, { maxEditLength: 256 })
    : undefined
  if (!parts) return {
    removedSpans: [{ kind: 'removed', text: oldLine }],
    addedSpans: [{ kind: 'added', text: newLine }],
  }
  const removedSpans: WordSpan[] = []
  const addedSpans: WordSpan[] = []
  for (const part of parts) {
    if (part.added) {
      addedSpans.push({ kind: 'added', text: part.value })
    } else if (part.removed) {
      removedSpans.push({ kind: 'removed', text: part.value })
    } else {
      removedSpans.push({ kind: 'unchanged', text: part.value })
      addedSpans.push({ kind: 'unchanged', text: part.value })
    }
  }
  return { removedSpans, addedSpans }
}

/**
 * Order-sensitive Myers line diff from `from` (current) → `to` (revision) using `diff` package.
 * Pairs 1-to-1 adjacent removed/added lines with exact word-level highlight spans.
 */
export function diffLines(from: string, to: string, highlight = true): LineDiffResult {
  const a = splitLines(from)
  const b = splitLines(to)
  const total = b.filter((line) => line.trim()).length
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return { lines: [], added: 0, removed: 0, total, truncated: true }
  }
  if (a.length === 0 && b.length === 0) {
    return { lines: [], added: 0, removed: 0, total, truncated: false }
  }

  const normFrom = a.join('\n')
  const normTo = b.join('\n')
  // Use newlineIsToken-free line diff; append trailing \n when non-empty so final-line changes split cleanly.
  const hunks = myersDiffLines(normFrom ? `${normFrom}\n` : '', normTo ? `${normTo}\n` : '', { maxEditLength: 800 })
  if (!hunks) return { lines: [], added: 0, removed: 0, total, truncated: true }

  const lines: DiffLine[] = []
  let oldNo = 1
  let newNo = 1
  let added = 0
  let removed = 0

  for (const hunk of hunks) {
    const raw = hunk.value.endsWith('\n') ? hunk.value.slice(0, -1) : hunk.value
    const hunkLines = raw === '' && hunk.value === '' ? [] : raw.split('\n')
    for (const text of hunkLines) {
      if (hunk.added) {
        lines.push({ kind: 'added', text, oldNo: null, newNo })
        newNo += 1
        added += 1
      } else if (hunk.removed) {
        lines.push({ kind: 'removed', text, oldNo, newNo: null })
        oldNo += 1
        removed += 1
      } else {
        lines.push({ kind: 'unchanged', text, oldNo, newNo })
        oldNo += 1
        newNo += 1
      }
    }
  }

  // Attach word-level Myers spans for paired 1-to-1 removed/added runs
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].kind === 'removed') {
      let remEnd = i
      while (remEnd < lines.length && lines[remEnd].kind === 'removed') remEnd += 1
      let addEnd = remEnd
      while (addEnd < lines.length && lines[addEnd].kind === 'added') addEnd += 1
      const remCount = remEnd - i
      const addCount = addEnd - remEnd
      if (remCount > 0 && remCount === addCount) {
        for (let k = 0; k < remCount; k += 1) {
          const was = lines[i + k]
          const now = lines[remEnd + k]
          if (was.text.trim() && now.text.trim()) was.paired = now.paired = true
          if (!highlight) continue
          const { removedSpans, addedSpans } = diffLineWords(lines[i + k].text, lines[remEnd + k].text)
          lines[i + k].wordSpans = removedSpans
          lines[remEnd + k].wordSpans = addedSpans
        }
      }
      i = addEnd - 1
    }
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
