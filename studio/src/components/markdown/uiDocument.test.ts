
import { describe, expect, it } from 'vitest'
import { parseMarkdownBlocks } from './markdownBlocks'
import { splitMarkdownIntoSourceBlocks } from './liveMarkdownBlocks'
import { parseWeftUiStreaming } from './generativeUiSpec'
import { parseMdxUiStreaming } from './mdxGenerativeUi'
import { checkedKey, choiceKey, plainUiMarkdown, readUiSpecs, snapshotMarkdown } from './uiDocument'
import { deferUiPrefix, mapSources, sourceAt } from './uiSource'

const grid = '<MetricGrid title="交付 > 计划"><Metric label="封面" value="7"/></MetricGrid>'
const list = [
  '<Checklist',
  ' title="校对"',
  ' items={[{"label":"图 > 文","checked":"false"},{"label":"页码","checked":true}]}',
  '/>',
].join('\n')

describe('shared Markdown, MDX and snapshot boundaries', () => {
  it.each(['mdx', 'intelligent-ui', 'mdx-ui', 'MDX'])('keeps %s fences, adjacent JSX and ordinary code on their own lines', lang => {
    const literal = '````tsx title="example"\n' + grid + '\n```\n````'
    const fenced = '~~~ ' + lang + '\n' + grid + '\n~~~'
    const doc = [literal, list, fenced, '后记'].join('\n')
    expect(splitMarkdownIntoSourceBlocks(doc).map(b => b.raw)).toEqual([literal, list, fenced, '后记'])
    const blocks = parseMarkdownBlocks(doc)
    expect(blocks).toHaveLength(4)
    expect(blocks[0]).toMatchObject({ type: 'code', language: 'tsx', code: grid + '\n```' })
    expect(blocks[1]).toMatchObject({ type: 'mdx_ui', sourceLine: 4, source: list })
    expect(blocks[2]).toMatchObject({ type: 'code', sourceLine: 8, code: grid })
    expect(plainUiMarkdown(doc)).toBe([literal, '校对', '[ ] 图 > 文', '[x] 页码', '交付 > 计划', '封面: 7', '后记'].join('\n'))
    expect(mapSources(doc, (_, raw) => raw)).toBe(doc)
  })

  it('replaces only the touched range, keeping CRLF, embedded ticks, untrusted attributes and unrelated code out of the snapshot', () => {
    const raw = '<Checklist title="一次"><Item label="```" onClick={window.alert(1)}/></Checklist>'
    const prefix = '---\r\ntitle: 印刷\r\n---\r\n\r\n'
    const suffix = '\r\n\r\n' + grid + '\r\n```js\r\nconst x = 1\r\n```\r\n'
    const doc = prefix + raw + suffix
    const source = sourceAt(doc.split('\n'), 4)!
    const spec = readUiSpecs(source)[0]
    if (spec.kind !== 'checklist') throw new Error('missing checklist')
    const changed = snapshotMarkdown(doc, {
      [choiceKey(4, 0, spec)]: { kind: 'checklist', checked: { [checkedKey(spec.items, 0)]: true } },
    })
    expect(changed.startsWith(prefix + '```weft-ui\r\n')).toBe(true)
    expect(changed.endsWith('```' + suffix)).toBe(true)
    expect(changed).not.toMatch(/window\.alert|onClick/)
    expect(plainUiMarkdown(changed)).toContain('[x] ```')
    expect(snapshotMarkdown(doc, {})).toBe(doc)
  })

  it('defers only probable MDX prefixes while streaming and never swallows literal example text', () => {
    for (const partial of ['<Check', '```intellig', '~~~weft-']) expect(deferUiPrefix('a\n' + partial)).toBe('a\n')
    for (const literal of ['```xml\n<Check', '```xml\n```', '<Other', '1 < 5', '```python']) {
      expect(deferUiPrefix(literal)).toBe(literal)
    }
  })

  it('uses the same bounded parsing on partial, broken and finalized blocks', () => {
    const partial = '{"kind":"checklist","items":[{"label":"准备","checked":"false"},{"lab'
    expect(parseWeftUiStreaming(partial)).toMatchObject({ ok: false, reason: 'json' })
    expect(parseWeftUiStreaming(partial, true)).toMatchObject({ ok: true, streaming: true, specs: [{ items: [{ label: '准备', checked: false }] }] })
    const opening = '<Checklist><Item label="清点" checked={false}/>'
    expect(parseMdxUiStreaming(opening, true)).toMatchObject({ ok: true, streaming: true, specs: [{ items: [{ checked: false }] }] })
    expect(parseMdxUiStreaming(opening)).toMatchObject({ ok: false, streaming: false })
    expect(parseMdxUiStreaming(opening + '</SelectList>')).toMatchObject({ ok: false, streaming: false })
    expect(readUiSpecs({ lang: 'mdx', code: grid, unclosed: true })).toEqual([])
    expect(parseMdxUiStreaming(grid + '<Unknown />')).toMatchObject({ ok: false })
  })
})
