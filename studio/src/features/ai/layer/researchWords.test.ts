import { describe, expect, it } from 'vitest'
import type { ResearchRun, ResearchSource } from '../../../api/endpoints/researchRuns'
import { canGoOn, noticeWords } from './researchWords'

const run = (over: Partial<ResearchRun>, sources: Partial<ResearchSource>[] = []): ResearchRun => ({
  id: 'r', origin: 'composer', title: '', status: 'partial', phase: 'finished', note: '', links: [], steps: [], sources: sources as ResearchSource[],
  report: { headline: '', points: [], related: [], gaps: [], next: [], markdown: '', by: 'agent' }, suggestions: [],
  counts: { read: 1, failed: 1, searches: 0 }, limits: { max_pages: 12, max_searches: 6, max_minutes: 10 }, read: true,
  created_at: '2026-01-01T00:00:00Z', started_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:01:00Z', updated_at: '', ...over,
})

describe('whether research can go on', () => {
  it('offers it after a stop, a restart and a failure, and never once it is done', () => {
    expect((['failed', 'interrupted', 'cancelled'] as const).every((status) => canGoOn(run({ status })))).toBe(true)
    expect((['done', 'running', 'queued'] as const).some((status) => canGoOn(run({ status })))).toBe(false)
  })

  it('does not offer it for pages that stay closed', () => {
    expect(canGoOn(run({}, [{ status: 'missing' }, { status: 'login' }]))).toBe(false)
  })

  it('offers it when a page did not answer, when time ran out and when no model wrote the report', () => {
    expect(canGoOn(run({}, [{ status: 'timeout' }]))).toBe(true)
    expect(canGoOn(run({ finished_at: '2026-01-01T00:10:00Z' }))).toBe(true)
    expect(canGoOn(run({ report: { ...run({}).report!, by: 'weft' } }))).toBe(true)
  })
})

it('has words for every reason, and plain ones for a reason it does not know', () => {
  expect(noticeWords('certificate', true)).toBe('安全证书有问题')
  expect(noticeWords('something-new', false)).toBe('Could not be opened')
})
