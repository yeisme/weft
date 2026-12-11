import { describe, expect, it } from 'vitest'
import { compressDiff, countContentLines, diffLines, MAX_DIFF_LINES } from './revisionDiff'

const kinds = (from: string, to: string) => diffLines(from, to).lines.map((l) => `${l.kind}:${l.text}`)

describe('revisionDiff · order-sensitive Myers line diff', () => {
  it('reports identical documents as all unchanged with zero adds/removes', () => {
    const res = diffLines('# A\n\nbody', '# A\n\nbody')
    expect(res.added).toBe(0)
    expect(res.removed).toBe(0)
    expect(res.truncated).toBe(false)
    expect(res.lines.every((l) => l.kind === 'unchanged')).toBe(true)
    expect(res.total).toBe(2)
  })

  it('marks an edited line as one removal plus one addition in document order', () => {
    expect(kinds('## 版式原则\n网格使用 12 栏。\n尾行', '## 版式原则\n网格使用 8 栏，留白更大。\n尾行')).toEqual([
      'unchanged:## 版式原则',
      'removed:网格使用 12 栏。',
      'added:网格使用 8 栏，留白更大。',
      'unchanged:尾行',
    ])
  })

  it('numbers lines on both sides and nulls the side a line does not exist on', () => {
    const res = diffLines('a\nb', 'a\nc\nd')
    const added = res.lines.filter((l) => l.kind === 'added')
    expect(added.map((l) => l.newNo)).toEqual([2, 3])
    expect(added.every((l) => l.oldNo === null)).toBe(true)
    expect(res.lines[0]).toMatchObject({ kind: 'unchanged', oldNo: 1, newNo: 1 })
  })

  it('handles pure insertions, pure deletions and empty inputs', () => {
    const ins = diffLines('', 'x\ny')
    expect(ins.added).toBe(2)
    expect(ins.removed).toBe(0)
    const del = diffLines('x\ny', '')
    expect(del.added).toBe(0)
    expect(del.removed).toBe(2)
    expect(diffLines('', '').lines).toEqual([]) // nothing to show for two empty documents
  })

  it('normalises CRLF and counts only non-blank lines for the total', () => {
    expect(countContentLines('a\r\n\r\n  \r\nb')).toBe(2)
    expect(kinds('a\r\nb', 'a\nb')).toEqual(['unchanged:a', 'unchanged:b'])
  })

  it('falls back to a truncated result beyond 2000 lines on either side', () => {
    const big = Array.from({ length: MAX_DIFF_LINES + 1 }, (_, i) => `l${i}`).join('\n')
    const res = diffLines(big, 'small')
    expect(res.truncated).toBe(true)
    expect(res.lines).toEqual([])
    expect(diffLines('a\nb', Array.from({ length: 5 }, (_, i) => `l${i}`).join('\n')).truncated).toBe(false)
  })

  it('compressDiff keeps context around changes and inserts a single context marker', () => {
    const lines = [
      ...Array.from({ length: 10 }, (_, i) => ({ kind: 'unchanged' as const, text: `u${i}`, oldNo: i + 1, newNo: i + 1 })),
      { kind: 'added' as const, text: 'new', oldNo: null, newNo: 11 },
    ]
    const out = compressDiff(lines, 2)
    expect(out.filter((l) => l.kind === 'context')).toHaveLength(1)
    expect(out.filter((l) => l.kind === 'unchanged')).toHaveLength(4)
    expect(out.at(-1)?.kind).toBe('added')
    expect(compressDiff(lines.slice(0, 5), 2)).toHaveLength(5)
  })
})
