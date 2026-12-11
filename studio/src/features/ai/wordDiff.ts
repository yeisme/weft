export interface WordDiffSegment {
  type: 'equal' | 'removed' | 'added'
  text: string
}

function tokenizeWords(text: string): string[] {
  if (!text) return []
  return text.match(/\S+|\s+/g) ?? []
}

/**
 * Computes a compact word-level diff between `before` and `after` using LCS.
 * Keeps whitespace tokens attached so rendered spans preserve exact spacing.
 */
export function computeWordDiff(before: string, after: string): WordDiffSegment[] {
  const a = tokenizeWords(before)
  const b = tokenizeWords(after)
  const m = a.length
  const n = b.length

  if (m === 0 && n === 0) return []
  if (m === 0) return [{ type: 'added', text: after }]
  if (n === 0) return [{ type: 'removed', text: before }]

  // Guard against quadratic blowup on very large strings.
  if (m * n > 20_000) {
    return [
      { type: 'removed', text: before },
      { type: 'added', text: after },
    ]
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1]
      }
    }
  }

  const raw: WordDiffSegment[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ type: 'equal', text: a[i] })
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: 'removed', text: a[i] })
      i += 1
    } else {
      raw.push({ type: 'added', text: b[j] })
      j += 1
    }
  }
  while (i < m) {
    raw.push({ type: 'removed', text: a[i] })
    i += 1
  }
  while (j < n) {
    raw.push({ type: 'added', text: b[j] })
    j += 1
  }

  // Merge adjacent segments of the same type for cleaner DOM output.
  const merged: WordDiffSegment[] = []
  for (const seg of raw) {
    const last = merged[merged.length - 1]
    if (last && last.type === seg.type) {
      last.text += seg.text
    } else {
      merged.push({ ...seg })
    }
  }
  return merged
}
