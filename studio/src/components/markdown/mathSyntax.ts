// Pure LaTeX-in-Markdown detection shared by the read renderer, the Live block splitter and the rich
// editor's inline tokeniser (§4.1). No React, no KaTeX: this file only decides WHAT is math, so the
// three consumers can never disagree about it.
//
//   Display:  `$$ x $$` on one line, or a block fenced by `$$` lines. A blank line ends the search
//             (LaTeX forbids paragraph breaks inside math), and an opener that never closes is plain
//             text — a half-streamed `$$` therefore stays a paragraph instead of swallowing the page.
//   Inline:   `$x^2$`. Pandoc's rules, so prices are not formulas: the opening `$` must hug
//             non-space text, the closing `$` must follow non-space text and must NOT be followed by a
//             digit (`$5–$10`, `$5,$6`), a backslash escapes (`\$`), and code spans / newlines never
//             sit inside a formula.

export interface DisplayMathMatch {
  /** The TeX between the delimiters, trimmed. */
  formula: string
  /** Index of the last line of the block (inclusive). */
  end: number
}

const SINGLE_LINE_DISPLAY_RE = /^\$\$\s*(\S(?:[^$]|\$(?!\$))*?)\s*\$\$$/

/**
 * Reads a display-math block that STARTS at `lines[start]`, or `null` when there is none. Accepts
 * `$$ E=mc^2 $$`, and the multi-line form where `$$` (optionally followed by TeX) opens the block and
 * a later line ends with `$$`.
 */
export function matchDisplayMath(lines: readonly string[], start: number): DisplayMathMatch | null {
  const first = lines[start]?.trim() ?? ''
  if (!first.startsWith('$$')) return null

  const single = SINGLE_LINE_DISPLAY_RE.exec(first)
  if (single) return { formula: single[1], end: start }

  const body: string[] = [first.slice(2)]
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (line === '') return null
    if (line.endsWith('$$')) {
      body.push(line.slice(0, -2))
      const formula = body.join('\n').trim()
      return formula ? { formula, end: i } : null
    }
    body.push(lines[i])
  }
  return null
}

/** True when a paragraph that is being accumulated must stop before `lines[index]` (a display block starts there). */
export const startsDisplayMath = (lines: readonly string[], index: number): boolean => matchDisplayMath(lines, index) !== null

// A backtick cannot be written inside `String.raw`\`…\`` without an escape that is a syntax error under
// the `u` flag (`INLINE_TOKEN_RE` uses it), so it is interpolated instead.
const BT = '`'
/** One formula unit: an escaped pair (`\$`, `\\`) or any char that cannot close or break the span. */
const UNIT = String.raw`\\[^\n]|[^$\\\n${BT}]`
const UNIT_NON_SPACE = String.raw`\\[^\n]|[^$\\\n\s${BT}]`

/**
 * Regex SOURCE (so it can sit inside the shared inline-format alternation) of, in match order:
 *  1. an escaped dollar `\$` — consumed first so it can never open a formula;
 *  2. inline display math `$$…$$` mid-paragraph;
 *  3. inline math `$…$` with the currency guards described above.
 */
export const INLINE_MATH_SOURCE =
  String.raw`\\\$|\$\$(?:[^$\n${BT}]|\$(?!\$))+?\$\$|` +
  String.raw`\$(?:${UNIT_NON_SPACE})(?:(?:${UNIT})*?(?:${UNIT_NON_SPACE}))?\$(?!\d)`

export interface InlineMath {
  formula: string
  /** `$$…$$` written inside a paragraph: typeset as display math. */
  display: boolean
}

/** `$5 and he has 6$` satisfies the Pandoc rules but is prose about money, not a formula. */
function looksLikeProse(content: string): boolean {
  return /^\d[\d.,]*\s+\p{L}{2,}/u.test(content) && !/[\\^_{}=]/.test(content)
}

/**
 * Interprets one inline-format match. `null` means "this is not math": the caller must treat the
 * leading `$` as literal text and resume scanning one character later (see `scanInlineFormats`).
 */
export function parseInlineMath(raw: string): InlineMath | null {
  if (raw.startsWith('$$')) {
    const formula = raw.slice(2, -2).trim()
    return formula ? { formula, display: true } : null
  }
  if (!raw.startsWith('$') || raw.length < 3) return null
  const formula = raw.slice(1, -1)
  return looksLikeProse(formula) ? null : { formula, display: false }
}

/** True for the `\$` escape token (rendered as a literal dollar sign). */
export const isEscapedDollar = (raw: string): boolean => raw === '\\$'
