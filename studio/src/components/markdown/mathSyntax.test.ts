import { describe, expect, it } from 'vitest'
import { splitMarkdownIntoSourceBlocks } from './liveMarkdownBlocks'
import { parseMarkdownBlocks } from './markdownBlocks'
import { INLINE_MATH_SOURCE, matchDisplayMath, parseInlineMath } from './mathSyntax'
import { parseInlineWeftTokens } from './markdownTokens'
import { isRichDraft, parseRichBlock, scanInlineFormats, splitInlineAt } from './richBlockModel'

/** Every `$…$` / `$$…$$` the shared inline scanner accepts, as `[formula, display]`. */
const maths = (text: string) =>
  scanInlineFormats(text)
    .filter((t) => t.raw.startsWith('$'))
    .map((t) => {
      const m = parseInlineMath(t.raw)
      return [m?.formula, m?.display]
    })

describe('display math ($$ … $$)', () => {
  it('reads a single-line block and a multi-line block', () => {
    expect(matchDisplayMath(['$$ E = mc^2 $$'], 0)).toEqual({ formula: 'E = mc^2', end: 0 })
    expect(matchDisplayMath(['$$', 'x^2', '$$'], 0)).toEqual({ formula: 'x^2', end: 2 })
    expect(matchDisplayMath(['$$\\begin{aligned}', 'a &= b \\\\', 'c &= d', '\\end{aligned}$$'], 0)).toEqual({
      formula: '\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}',
      end: 3,
    })
  })

  it('refuses what is not a closed block: no closer, a blank line inside, empty body, prose that starts with $$', () => {
    expect(matchDisplayMath(['$$', 'x^2'], 0)).toBeNull()
    expect(matchDisplayMath(['$$', 'x^2', '', 'y', '$$'], 0)).toBeNull()
    expect(matchDisplayMath(['$$', '$$'], 0)).toBeNull()
    expect(matchDisplayMath(['$$ is how a block starts'], 0)).toBeNull()
    expect(matchDisplayMath(['plain'], 0)).toBeNull()
  })

  it('becomes a `math` block in the renderer, ends a paragraph without a blank line, and stays inside code fences', () => {
    expect(parseMarkdownBlocks('$$\nx^2\n$$')).toEqual([{ type: 'math', formula: 'x^2' }])
    expect(parseMarkdownBlocks('Given:\n$$ a+b $$\nthen')).toEqual([
      { type: 'paragraph', text: 'Given:' },
      { type: 'math', formula: 'a+b' },
      { type: 'paragraph', text: 'then' },
    ])
    expect(parseMarkdownBlocks('```\n$$\nx\n$$\n```').map((b) => b.type)).toEqual(['code'])
    // A half-streamed opener must not swallow the rest of the page.
    expect(parseMarkdownBlocks('$$\nx^2\n\nNext paragraph').map((b) => b.type)).toEqual(['paragraph', 'paragraph'])
  })

  it('is ONE source block for the Live editor, in step with the renderer', () => {
    const doc = 'Intro\n$$\nx^2\n$$\nOutro\n\n$$ y $$'
    expect(splitMarkdownIntoSourceBlocks(doc).map((b) => b.raw)).toEqual(['Intro', '$$\nx^2\n$$', 'Outro', '$$ y $$'])
  })

  it('is never edited on the rich surface, and ends a multi-line rich paragraph', () => {
    expect(parseRichBlock('$$\nx^2\n$$')).toBeNull()
    expect(parseRichBlock('$$ x $$')).toBeNull()
    expect(parseRichBlock('Line\n$$\nx\n$$')).toBeNull()
    expect(isRichDraft('$$ not closed')).toBe(true) // a stray `$$` is just text
  })
})

describe('inline math ($ … $)', () => {
  it('reads formulas, including CJK neighbours, stars, escaped dollars and inline $$', () => {
    expect(maths('Euler: $e^{i\\pi}+1=0$ done')).toEqual([['e^{i\\pi}+1=0', false]])
    expect(maths('设$x$为正数，$y_i$ 也是')).toEqual([['x', false], ['y_i', false]])
    expect(maths('$f^*$ and $g^*$ with stars')).toEqual([['f^*', false], ['g^*', false]])
    expect(maths('$a\\$b$')).toEqual([['a\\$b', false]])
    expect(maths('$2x+1$ and $3$')).toEqual([['2x+1', false], ['3', false]])
    expect(maths('see $$ a+b $$ here')).toEqual([['a+b', true]])
  })

  it('does not mistake money for math: $19.99, $5–$10, $5,$6, US$5 vs CA$5, "$5 and he has 6$"', () => {
    for (const prose of [
      'costs $19.99 today',
      'between $5–$10 only',
      'from $5 to $10',
      'total $5,$6',
      'US$5 vs CA$5',
      '$19.99 and $29.99',
      '$5 and he has 6$ more',
      'a $ b $ c',
      'unclosed $x and more',
    ]) {
      expect(maths(prose), prose).toEqual([])
    }
  })

  it('never opens on an escaped dollar, and never reaches into a code span', () => {
    const tokens = scanInlineFormats('Pay \\$5 and \\$10, code `$x$`, then $y$')
    expect(tokens.map((t) => t.raw)).toEqual(['\\$', '\\$', '`$x$`', '$y$'])
    expect(scanInlineFormats('price `x$y` and $10').map((t) => t.raw)).toEqual(['`x$y`'])
  })

  it('claims a whole formula before emphasis can read its stars (`$a*b + c*d$`)', () => {
    expect(scanInlineFormats('$a*b + c*d$ and *real*').map((t) => t.raw)).toEqual(['$a*b + c*d$', '*real*'])
  })

  it('is tokenised for nested text (inside bold) with the same rules', () => {
    const kinds = parseInlineWeftTokens('Cost $O(n)$, \\$5 and $5–$10').map((t) => t.kind)
    expect(kinds).toEqual(['text', 'math', 'text', 'dollar', 'text'])
    expect(parseInlineWeftTokens('only $19.99 here').map((t) => t.kind)).toEqual(['text'])
  })

  it('compiles under the `u` flag the second-level tokenizer uses', () => {
    expect(() => new RegExp(INLINE_MATH_SOURCE, 'gu')).not.toThrow()
  })

  it('is never torn apart by a caret split, and a price stays editable text', () => {
    expect(splitInlineAt('a $x^2 + y$ b', 5)).toEqual(['a ', '$x^2 + y$ b'])
    expect(splitInlineAt('a $x^2 + y$ b', 9)).toEqual(['a $x^2 + y$', ' b'])
    expect(splitInlineAt('pay $5 and $10', 8)).toEqual(['pay $5 a', 'nd $10'])
  })
})
