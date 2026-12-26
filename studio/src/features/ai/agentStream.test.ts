import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAgentSession, type AgentMessageDTO, type AgentSessionDTO } from '../../api/endpoints/acp'
import type { AgentStreamEventDTO } from '../../api/endpoints/agents'
import type { AgentChunkEventDTO, AgentStatusEventDTO } from '../../api/sse'
import { applyAgentSSEToRunStore, useAgentRunStore } from '../../state/agentRunStore'
import { createStudioQueryClient } from '../../state/queryClient'
import { readStream, recordAgentEvent, refreshAgentSession, threadMessages } from './agentStream'

vi.mock('../../api/endpoints/acp', async (original) => ({ ...await original<object>(), getAgentSession: vi.fn() }))

const message = (id: string, role: string, run_id: string, content_markdown: string) =>
  ({ id, session_id: 's', role, run_id, content_markdown, created_at: '2026-12-26T10:00:00Z' }) as AgentMessageDTO
const text = (run_id: string, delta: string): AgentChunkEventDTO => ({ session_id: 's', run_id, kind: 'text', delta })
const status = (run_id: string, value: string, message_id?: string) =>
  ({ session_id: 's', run_id, status: value, message_id }) as AgentStatusEventDTO

/** The page fetches the conversation the way it is on the server by now. */
async function fetched(qc: ReturnType<typeof createStudioQueryClient>, value: string, messages: AgentMessageDTO[]) {
  vi.mocked(getAgentSession).mockResolvedValue({ id: 's', status: value, messages } as AgentSessionDTO)
  await refreshAgentSession(qc, 's', new AbortController().signal)
  return () => threadMessages(messages, readStream(qc, 's').turns, 's', false).map((row) => [row.msg.id, row.msg.content_markdown])
}

beforeEach(() => useAgentRunStore.setState({ runsBySession: {}, activeRun: null, activeSessionId: null }))

describe('events that come after the conversation was fetched', () => {
  const asked = message('u1', 'user', '', 'Which one is calm?')
  const whole = message('m1', 'assistant', 'r1', 'The grey one, by far.')

  it('do not write a finished answer a second time', async () => {
    const qc = createStudioQueryClient()
    recordAgentEvent(qc, status('r1', 'running'))
    recordAgentEvent(qc, text('r1', 'The grey'))
    const rows = await fetched(qc, 'completed', [asked, whole])
    for (const event of [text('r1', ' one, by'), text('r1', ' far.'), { ...text('r1', ''), kind: 'done', message_id: 'm1' }, status('r1', 'completed', 'm1')]) {
      recordAgentEvent(qc, event)
    }
    expect(rows()).toEqual([['u1', asked.content_markdown], ['m1', whole.content_markdown]])
    expect(readStream(qc, 's').turns.at(-1)?.status).toBe('completed')
  })

  it('do not give an earlier answer the end of a later run', async () => {
    const qc = createStudioQueryClient()
    recordAgentEvent(qc, status('r1', 'running'))
    recordAgentEvent(qc, text('r1', whole.content_markdown))
    recordAgentEvent(qc, status('r1', 'completed', 'm1'))
    const again = message('u2', 'user', '', 'And the loudest?')
    const failed = message('m2', 'assistant', 'r2', 'The answer broke off.')
    const rows = await fetched(qc, 'failed', [asked, whole, again, failed])
    for (const event of [status('r2', 'running'), text('r2', 'The'), status('r2', 'failed', 'm2')]) recordAgentEvent(qc, event)
    expect(rows().map(([id]) => id)).toEqual(['u1', 'm1', 'u2', 'm2'])
    expect(readStream(qc, 's').turns.map((turn) => turn.status)).toEqual(['completed', 'failed'])
  })

  it('leave what a run did with its own answer when two of them ended meanwhile', async () => {
    const qc = createStudioQueryClient()
    recordAgentEvent(qc, { session_id: 's', run_id: 'r1', kind: 'tool', tool_name: 'search_assets', step_id: 'a' })
    const later = [message('u2', 'user', '', 'And the loudest?'), message('m2', 'assistant', 'r2', 'The red one.')]
    await fetched(qc, 'completed', [asked, whole, ...later])
    const withSteps = threadMessages([asked, whole, ...later], readStream(qc, 's').turns, 's', false).filter((row) => row.turn?.steps.length)
    expect(withSteps.map((row) => row.msg.id)).toEqual(['m1'])
  })

  it('open a research again that goes on under the id it had', () => {
    const qc = createStudioQueryClient()
    recordAgentEvent(qc, status('rrn_1', 'running'))
    recordAgentEvent(qc, status('rrn_1', 'failed'))
    recordAgentEvent(qc, status('rrn_1', 'running'))
    expect(readStream(qc, 's').turns.at(-1)?.status).toBe('running')
  })

  it('do not put a finished run back to work in the box', () => {
    const say = (event: Partial<AgentStreamEventDTO>, isStatus = false) => applyAgentSSEToRunStore({ session_id: 's', run_id: 'r1', ...event }, isStatus)
    const phase = () => useAgentRunStore.getState().runsBySession.s?.phase
    say({ status: 'running', phase: 'thinking' }, true)
    say({ status: 'completed', phase: 'done' }, true)
    say({ kind: 'tool_start', tool_name: 'read_page', phase: 'tools' })
    say({ kind: 'step', step_id: 'a', step_status: 'running', phase: 'tools' })
    say({ kind: 'phase', phase: 'synthesizing' })
    expect(phase()).toBe('done')
    expect(useAgentRunStore.getState().runsBySession.s?.steps.some((step) => step.tool === 'read_page')).toBe(false)
    say({ status: 'running', phase: 'thinking' }, true)
    expect(phase()).toBe('thinking')
    say({ run_id: 'r2', kind: 'tool_start', tool_name: 'read_page', phase: 'tools' })
    expect(phase()).toBe('tools')
  })
})
