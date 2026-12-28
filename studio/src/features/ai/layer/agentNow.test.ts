import { describe, expect, it } from 'vitest'
import { researchNow, runNow } from './agentNow'
import type { ActiveAgentRun } from '../../../state/agentRunStore'
import type { ResearchRun } from '../../../api/endpoints/researchRuns'

const run = (phase: ActiveAgentRun['phase'], step?: ActiveAgentRun['steps'][number]): ActiveAgentRun => ({
  sessionId: 's', runId: 'r', goal: 'goal', phase, startedAt: 1, updatedAt: 2, steps: step ? [step] : [], artifacts: [],
})

const research = (status: ResearchRun['status'], extra: Partial<ResearchRun> = {}): ResearchRun => ({
  id: 'r', origin: 'composer', title: 'Research', status, phase: status === 'running' ? 'searching' : 'finished', note: '',
  links: [], steps: [], sources: [], suggestions: [], counts: { read: 0, failed: 0, searches: 0 },
  limits: { max_pages: 10, max_searches: 3, max_minutes: 5 }, read: false,
  created_at: '', updated_at: '', ...extra,
})

describe('agent now', () => {
  it.each([
    ['weft_search', 'searching', 'Searching your library'],
    ['write_file', 'writing', 'Writing'],
    ['inspect_file', 'reading', 'Reading'],
  ])('uses human words for %s', (tool, state, words) => {
    expect(runNow(run('tools', { id: 'step', kind: 'tool', label: tool, tool, status: 'running' }), false)).toMatchObject({ state, words })
  })

  it('describes a tool waiting for approval', () => {
    expect(runNow(run('tools', { id: 'step', kind: 'tool', label: 'publish', tool: 'write_file', status: 'approval_required' }), false)).toMatchObject({ state: 'waiting', words: 'Waiting for your OK' })
  })

  it('describes research while it runs and each ending', () => {
    expect(researchNow(research('running', { phase: 'reading', counts: { read: 3, failed: 0, searches: 1 } }), false)).toMatchObject({ busy: true, state: 'reading', words: 'Researching · 3 pages read' })
    expect(researchNow(research('done', { counts: { read: 4, failed: 0, searches: 1 } }), false)).toMatchObject({ busy: false, state: 'done', words: 'Research done · 4 pages' })
    expect(researchNow(research('failed'), false).words).toBe('The research failed')
    expect(researchNow(research('interrupted'), false).words).toBe('Research was interrupted')
  })
})
