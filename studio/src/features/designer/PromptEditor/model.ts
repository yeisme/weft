export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

export interface OutlineItem {
  /** Stable local-only identifier derived from heading level, title, and occurrence index. */
  id: string
  level: HeadingLevel
  title: string
  line: number
  from: number
  to: number
}

export interface TokenSpan {
  name: string
  from: number
  to: number
  state: 'declared' | 'undeclared'
}

export interface LockedRange {
  id: string
  from: number
  to: number
}

const ATX_HEADING_RE = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/
const FENCE_RE = /^[ \t]{0,3}(`{3,}|~{3,})/
const TOKEN_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*\}\}/g

/**
 * Derives an ATX Markdown heading outline read-only from raw text.
 * Never modifies or re-serializes source bytes.
 */
export function extractOutline(text: string): OutlineItem[] {
  const headings: Array<{
    level: HeadingLevel
    title: string
    line: number
    from: number
  }> = []

  let offset = 0
  let lineNum = 1
  let activeFence: string | null = null

  while (offset <= text.length) {
    const nextLf = text.indexOf('\n', offset)
    const lineEnd = nextLf === -1 ? text.length : nextLf
    const rawLine = text.slice(offset, lineEnd)
    const cleanLine = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine

    const fenceMatch = FENCE_RE.exec(cleanLine)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (!activeFence) {
        activeFence = marker[0]
      } else if (cleanLine.trimStart().startsWith(activeFence.repeat(3))) {
        activeFence = null
      }
    } else if (!activeFence) {
      const match = ATX_HEADING_RE.exec(cleanLine)
      if (match) {
        headings.push({
          level: match[1].length as HeadingLevel,
          title: match[2].trim(),
          line: lineNum,
          from: offset,
        })
      }
    }

    if (nextLf === -1) break
    offset = nextLf + 1
    lineNum += 1
  }

  const seenCount = new Map<string, number>()

  return headings.map((h, idx) => {
    let to = text.length
    for (let j = idx + 1; j < headings.length; j += 1) {
      if (headings[j].level <= h.level) {
        to = headings[j].from
        break
      }
    }
    const baseKey = `h${h.level}:${h.title.toLowerCase()}`
    const count = seenCount.get(baseKey) ?? 0
    seenCount.set(baseKey, count + 1)
    return {
      id: `${baseKey}#${count}`,
      level: h.level,
      title: h.title,
      line: h.line,
      from: h.from,
      to,
    }
  })
}

/**
 * Extracts {{var}} placeholder spans from raw prompt text without parsing AST.
 * Ignores escaped \{\{var\}\} sequences.
 */
export function extractTokens(text: string, declaredNames: ReadonlySet<string>): TokenSpan[] {
  const spans: TokenSpan[] = []
  TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN_RE.exec(text)) !== null) {
    const from = match.index
    if (from > 0 && text[from - 1] === '\\') {
      continue
    }
    const name = match[1]
    spans.push({
      name,
      from,
      to: from + match[0].length,
      state: declaredNames.has(name) ? 'declared' : 'undeclared',
    })
  }
  return spans
}

export function extractUniqueTokenNames(text: string): string[] {
  const seen = new Set<string>()
  const empty = new Set<string>()
  for (const span of extractTokens(text, empty)) {
    seen.add(span.name)
  }
  return Array.from(seen)
}

/**
 * Finds the immediate adjacent sibling heading index (same level, contiguous range).
 */
export function findReorderSiblingIndex(
  outline: OutlineItem[],
  index: number,
  direction: 'up' | 'down',
): number | null {
  const current = outline[index]
  if (!current) return null

  if (direction === 'up') {
    for (let i = index - 1; i >= 0; i -= 1) {
      if (outline[i].level < current.level) return null
      if (outline[i].level === current.level && outline[i].to === current.from) {
        return i
      }
    }
    return null
  }

  for (let i = index + 1; i < outline.length; i += 1) {
    if (outline[i].level < current.level) return null
    if (outline[i].level === current.level && current.to === outline[i].from) {
      return i
    }
  }
  return null
}

/**
 * Reorders two adjacent sibling heading sections via pure byte-range slicing.
 * Zero Markdown AST parsing or re-serialization — untouched bytes remain bit-identical.
 */
export function reorderOutlineSection(
  text: string,
  index: number,
  direction: 'up' | 'down',
): { text: string; newIndex: number } | null {
  const outline = extractOutline(text)
  const siblingIndex = findReorderSiblingIndex(outline, index, direction)
  if (siblingIndex === null) return null

  const firstIdx = Math.min(index, siblingIndex)
  const secondIdx = Math.max(index, siblingIndex)
  const first = outline[firstIdx]
  const second = outline[secondIdx]

  if (first.to !== second.from) return null

  const sliceA = text.slice(first.from, first.to)
  const sliceB = text.slice(second.from, second.to)

  const splitTrailingNewlines = (s: string): [string, string] => {
    const match = /(?:\r?\n)+$/.exec(s)
    if (!match) return [s, '']
    return [s.slice(0, match.index), match[0]]
  }

  const [bodyA, sepA] = splitTrailingNewlines(sliceA)
  const [bodyB, sepB] = splitTrailingNewlines(sliceB)

  const nextText = text.slice(0, first.from) + bodyB + sepA + bodyA + sepB + text.slice(second.to)
  return { text: nextText, newIndex: siblingIndex }
}

export function computeLockedRanges(
  outline: OutlineItem[],
  lockedIds: readonly string[],
): LockedRange[] {
  if (lockedIds.length === 0) return []
  const set = new Set(lockedIds)
  return outline
    .filter((item) => set.has(item.id))
    .map((item) => ({ id: item.id, from: item.from, to: item.to }))
}
