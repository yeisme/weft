import { describe, expect, it } from 'vitest'
import { diffLineWords } from './revisionDiff'
import { sizeWords, versionsOf, whenWords, whyWords } from './revisionWords'

const state = (doc: string, title = '纸样', summary = '') => ({ title, summary, doc })
const record = (id: string, doc: string, created_at: string) => ({ id, project_id: 'prj', title: '纸样', summary: '', markdown_doc: doc, actor: 'user', reason: 'edit', char_count: doc.length, created_at })

describe('the earlier versions of a document', () => {
  it('pairs every state with the record that was taken as it was made', () => {
    // A record holds what was there before the change it notes, so each state is told by the record before its own.
    const records = [record('r2', 'two', '2026-12-29T10:00:00Z'), record('r1', 'one', '2026-12-29T09:00:00Z')]
    expect(versionsOf(records, state('three')).map((v) => [v.key, v.state.doc, v.made?.id])).toEqual([
      ['current', 'three', 'r2'], ['r2', 'two', 'r1'], ['r1', 'one', undefined],
    ])
    expect(versionsOf([], state('three'))).toEqual([])
  })

  it('names today and yesterday, and always says the time', () => {
    const at = (year: number, month: number, date: number, hour: number, minute: number) => new Date(year, month - 1, date, hour, minute)
    const now = at(2026, 12, 29, 20, 0).getTime()
    const said = (when: Date, zh: boolean) => whenWords(when.toISOString(), zh, now)
    expect(said(at(2026, 12, 29, 18, 5), true)).toBe('今天 18:05')
    expect(said(at(2026, 12, 28, 23, 59), true)).toBe('昨天 23:59')
    expect(said(at(2026, 12, 28, 23, 59), false)).toBe('Yesterday 23:59')
    expect(said(at(2026, 12, 20, 9, 0), true)).toBe('12月20日 09:00')
    expect(said(at(2025, 12, 20, 9, 0), false)).toBe('Dec 20, 2025 09:00')
    expect(whenWords('soon', true, now)).toBe('soon')
  })

  it('says why in words and never in the code of the service', () => {
    const why = (reason: string, actor = 'agent', zh = true) => whyWords({ reason, actor }, zh)
    expect(why('edit', 'user')).toBe('你改的')
    expect(why('before_restore', 'user')).toBe('回到了旧版本')
    expect(why('proposal:补一段结语')).toBe('接受了 Agent 的提议「补一段结语」')
    expect(why('proposal:')).toBe('接受了 Agent 的提议')
    expect(why('agent_edit')).toBe('Agent 改的')
    expect(why('tighten.v2')).toBe('Agent 改的')
    expect(why('按要求缩短了开头')).toBe('Agent：按要求缩短了开头')
    expect(why('Tightened the opening', 'agent', false)).toBe('Agent: Tightened the opening')
  })

  it('preserves whitespace in both versions and bounds inline work on very long lines', () => {
    const prev = 'Lead  sentence.  '
    const next = 'Lead sentence.'
    const spans = diffLineWords(prev, next)
    expect(spans.removedSpans.map((s) => s.text).join('')).toBe(prev)
    expect(spans.addedSpans.map((s) => s.text).join('')).toBe(next)
    const long = 'title '.repeat(5000)
    expect(diffLineWords('before', long).addedSpans).toEqual([{ kind: 'added', text: long }])
    expect(sizeWords(state('a\n\nc'), state('\nb\nc'), true)).toEqual(['加了 1 行', '删了 1 行'])
  })

  it('says how much changed in lines', () => {
    expect(sizeWords(state('a\nb\nc'), state('a\nB\nc'), true)).toEqual(['改了 1 行'])
    expect(sizeWords(state('a'), state('a\nb\n\nc'), true)).toEqual(['加了 2 行'])
    expect(sizeWords(state('a\nb\nc'), state('a'), false)).toEqual(['2 removed'])
    expect(sizeWords(state('a'), state('a', '色样', '新摘要'), true)).toEqual(['改了标题', '改了摘要'])
    expect(sizeWords(state('a\nb'), state('a\n\nb'), true)).toEqual(['只动了空行'])
    expect(sizeWords(state('a'), state(Array.from({ length: 2100 }, (_, i) => `${i}`).join('\n')), true)).toEqual(['改动很多'])
  })
})
