import { describe, expect, it } from 'vitest'
import type { StudioLocale } from '../../i18n'
import { prototypeCardCopy } from './prototypeCardCopy'

const at = { created_at: '2026-12-20T08:00:00Z', updated_at: '2026-12-22T08:00:00Z' }
const copy = (title: string, summary = '', locale: StudioLocale = 'zh-CN') => prototypeCardCopy({ title, summary, ...at }, locale)

describe('prototypeCardCopy · titles', () => {
  it('replaces the legacy row that stored a fence marker as its title', () => {
    const legacy = '```weft-ui\n{"items":[{"title":"对比度","body":"4.5:1"},{"title":"留白","body":"24px"}]}'
    expect(copy('```weft-ui', legacy)).toEqual({ title: '未命名原型', summary: '更新于 2026-12-22', summaryIsMeta: true })
    expect(copy('```weft-ui', legacy, 'en')).toEqual({ title: 'Untitled Prototype', summary: 'Updated 2026-12-22', summaryIsMeta: true })
  })

  it('takes the title out of a card payload, whole or cut short', () => {
    expect(copy('```weft-ui', '```weft-ui\n{"kind":"checklist","title":"发布前检查","items":[]}\n```').title).toBe('发布前检查')
    expect(copy('```weft-ui', '```weft-ui\n{"title":"Launch \\"A\\" checklist","items":[{"title":"Row').title).toBe('Launch "A" checklist')
    expect(copy('```weft-ui {"title":"结账流程"}```').title).toBe('结账流程')
    expect(copy('{"title":"定价页","items":[{"title":"免费版"}]}').title).toBe('定价页')
    expect(copy('```mdx-ui', '```mdx-ui\n<MetricGrid title="增长看板">\n<Metric label="DAU" />\n</MetricGrid>\n```').title).toBe('增长看板')
  })

  it('never names a prototype after one of its rows', () => {
    expect(copy('```json', '```json\n{"items":[{"title":"第一行"}],"title":"  "}\n```').title).toBe('未命名原型')
    expect(copy('```weft-ui', '```weft-ui\n[{"kind":"cards","items":[{"title":"第一行"}]}]\n```').title).toBe('未命名原型')
    expect(copy('```weft-ui', '```weft-ui\n[{"kind":"cards","title":"卡片组"}]\n```').title).toBe('卡片组')
  })

  it('prefers prose that stands beside a block', () => {
    expect(copy('# 结账流程\n```weft-ui\n{"title":"卡片"}\n```').title).toBe('结账流程')
  })

  it.each(['LaunchPad Studio PRD Prototype', 'Use `Button` {primary}', 'a < b', 'Plan [v2]', '未命名的想法'])('leaves a typed title alone: %s', (typed) => {
    expect(copy(`  ${typed} `).title).toBe(typed)
  })

  it.each(['Untitled Prototype', '未命名交互原型', 'untitled prototype', ''])('shows the placeholder %j in the reader’s language', (stored) => {
    expect(copy(stored).title).toBe('未命名原型')
    expect(copy(stored, '', 'en').title).toBe('Untitled Prototype')
  })
})

describe('prototypeCardCopy · summaries', () => {
  it('localizes the summary the daemon writes for a prototype built from a project', () => {
    const en = 'Synthesized from Build project "LaunchPad Studio PRD" (4 screens)'
    expect(copy('LaunchPad', en).summary).toBe('由落地项目「LaunchPad Studio PRD」生成（4 个屏幕）')
    expect(copy('LaunchPad', en, 'en').summary).toBe(en)
    expect(copy('LaunchPad', 'synthesized from build project "The \\"Big\\" (one)" (1 screen)').summary).toBe('由落地项目「The "Big" (one)」生成（1 个屏幕）')
  })

  it('keeps the prose around blocks and drops the blocks', () => {
    expect(copy('T', '先看这张卡：\n```weft-ui\n{"items":[]}\n```\n**再**确认[文案](https://x.test)。').summary).toBe('先看这张卡： 再确认文案。')
    expect(copy('T', 'Pricing notes {"items":[{"title":"Row"}]} and next steps', 'en').summary).toBe('Pricing notes and next steps')
    expect(copy('T', 'Before <MetricGrid title="x"><Metric /></MetricGrid> after', 'en').summary).toBe('Before after')
  })

  it.each([
    '```json\n{"a":1}\n```',
    '{"items":[{"title":"A","body":"cut sho',
    '[{"kind":"cards"}]',
    '<MetricGrid title="x">\n<Metric',
    '~~~weft-ui\n{}\n~~~',
    '   ',
  ])('falls back to a plain fact when nothing readable is left: %j', (stored) => {
    expect(copy('Season recap', stored)).toEqual({ title: 'Season recap', summary: '更新于 2026-12-22', summaryIsMeta: true })
  })

  it('does not repeat the title as its own summary, and shows nothing without a date', () => {
    expect(copy('Season recap', 'Season recap').summaryIsMeta).toBe(true)
    expect(prototypeCardCopy({ title: 'T', summary: '', created_at: '', updated_at: '' }, 'en')).toEqual({ title: 'T', summary: '', summaryIsMeta: true })
  })

  it('leaves ordinary prose with braces and angle brackets alone', () => {
    const text = 'Six slides: hook, numbers {3}, a < b, one ask.'
    expect(copy('Deck', text, 'en').summary).toBe(text)
  })
})
