import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '../../../state/ui'
import { AgentThreadView } from '../AgentThreadView'
import { fakeDaemon, mount, resetAgent, Sheet } from './agentTestKit'

beforeEach(() => resetAgent())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const status = () => screen.getByTestId('agent-status')
const stop = () => within(status()).getByRole('button', { name: 'Stop' })
const stepsToggle = () => screen.getByRole('button', { name: /Execution steps/ })

describe('a run, from the first step to the saved answer', () => {
  it('shows the steps and the words as they arrive, and keeps one copy once the turn is saved', async () => {
    useUIStore.setState({ activeSessionId: 's', agentDocked: true })
    const proposal = { id: 'p1', title: 'Add a label', summary: 'Use the design tag', applied: false }
    const asked = { id: 'asked', role: 'user', content_markdown: 'See @[Grid](weft://project/grid)' }
    const answer = { id: 'answer', role: 'assistant', content_markdown: '**Final** text', proposals: [proposal], run_id: 'run' }
    let saved = false
    const waiting: Array<{ turn_id: string; prompt: string; asset_ids: string[]; created_at: string }> = []
    const daemon = fakeDaemon(({ method, path, body }) => {
      if (method === 'GET' && path === '/api/v1/agent/sessions/s') return { id: 's', status: saved ? 'completed' : 'running', messages: saved ? [asked, answer] : [asked] }
      if (path.endsWith('/sessions/s/queue')) return { items: [...waiting], paused: false }
      if (path.endsWith(':prompt')) {
        waiting.push({ turn_id: 'next', prompt: String(body?.prompt), asset_ids: [], created_at: '' })
        return Response.json({ session: { id: 's', status: 'running' }, queued: true, queued_count: 1 }, { status: 202 })
      }
      if (path.endsWith(':apply-proposal')) return { applied_proposal_id: 'p1', run: { id: 'run' } }
    })
    const { emit } = mount(<AgentThreadView />)
    expect(await screen.findByText('Grid')).toBeVisible()
    expect(document.body.textContent).not.toContain('weft://')
    const chunk = (data: object) => emit('agent.chunk', { session_id: 's', run_id: 'run', ...data })

    // The daemon names the run with its first phase, then reports the steps of it.
    chunk({ kind: 'phase', phase: 'context' })
    expect(status()).toHaveTextContent('Looking at what you gave me')
    chunk({ kind: 'step', step_id: 'load', step_label: 'Load context', step_status: 'running' })
    expect(await screen.findByRole('button', { name: /Execution steps/ })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(stepsToggle())
    expect(screen.getByTestId('agent-run-step-load')).toHaveAttribute('data-status', 'running')
    chunk({ kind: 'step', step_id: 'load', step_status: 'done' })
    expect(screen.getByTestId('agent-run-step-load')).toHaveAttribute('data-status', 'ok')
    chunk({ kind: 'tool_start', step_id: 'find', tool_name: 'weft_search', step_label: 'Search references' })
    expect(status()).toHaveTextContent('Search references')
    expect(screen.getByTestId('agent-run-step-find')).toHaveAttribute('data-status', 'running')
    chunk({ kind: 'tool', step_id: 'find', tool_name: 'weft_search', step_label: 'Search references', step_status: 'ok', duration_ms: 42 })
    expect(screen.getByTestId('agent-run-step-find')).toHaveAttribute('data-status', 'ok')
    expect(screen.getByTestId('agent-run-step-find')).toHaveTextContent('42ms')

    chunk({ kind: 'text', delta: '**Final**' })
    const bubble = screen.getByTestId('agent-streaming-bubble')
    expect((await within(bubble).findByText('Final')).tagName).toBe('STRONG')
    expect(status()).toHaveTextContent('Writing the answer')
    chunk({ kind: 'text', delta: ' text' })
    await waitFor(() => expect(bubble).toHaveTextContent('Final text'))
    chunk({ kind: 'proposal', proposals: [proposal] })
    fireEvent.click(await within(bubble).findByRole('button', { name: /apply/i }))
    await waitFor(() => expect(daemon.sent('/agent/runs/run:apply-proposal').map((call) => call.body)).toEqual([{ proposal_id: 'p1' }]))

    // A second message waits in line behind the run.
    const input = screen.getByTestId('drawer-thread-input')
    fireEvent.change(input, { target: { value: 'Compare sizes next' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    const queue = await screen.findByTestId('agent-queue')
    expect(queue).toHaveTextContent('1 waiting')
    await waitFor(() => expect(queue).toHaveTextContent('Compare sizes next'))
    expect(daemon.sent('/acp/sessions/s:prompt')[0].body).toMatchObject({ prompt: 'Compare sizes next', async: true, queue: true })
    expect(input).toHaveValue('')

    // Another conversation that ends leaves this run alone.
    emit('agent.status', { session_id: 'someone-else', status: 'completed' })
    expect(stop()).toBeEnabled()

    saved = true
    waiting.length = 0
    emit('agent.status', { session_id: 's', status: 'completed', message_id: 'answer', queued_count: 0 })
    await screen.findByTestId('thread-copy-answer')
    expect(screen.queryByTestId('agent-streaming-bubble')).toBeNull()
    expect(screen.getByTestId('thread-scroll').textContent?.match(/Final text/g)).toHaveLength(1)
    await waitFor(() => expect(screen.queryByTestId('agent-queue')).toBeNull())
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    // What it did stays with the answer, folded away.
    expect(stepsToggle()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(stepsToggle())
    expect(screen.getByTestId('agent-run-step-find')).toHaveTextContent('Search references')
  })

  it('goes on while the conversation is folded away, and can be stopped from the box', async () => {
    useUIStore.setState({ activeSessionId: 'live' })
    const daemon = fakeDaemon(({ path }) => {
      if (path === '/api/v1/agent/sessions/live') return { id: 'live', status: 'running', messages: [{ id: 'u', role: 'user', content_markdown: 'Tidy the posters' }] }
      if (path.endsWith('/sessions/live/cancel')) return { cancelled: true, session_id: 'live', status: 'cancelled' }
    })
    const { emit } = mount(<Sheet />)
    const words = (delta: string) => emit('agent.chunk', { session_id: 'live', kind: 'text', delta })
    words('Buffered output')

    expect(screen.queryByTestId('thread-scroll')).toBeNull()
    expect(await screen.findByTestId('agent-status')).toHaveTextContent('Working')
    fireEvent.click(within(status()).getByRole('button', { name: 'Open' }))
    expect(await screen.findByText('Buffered output')).toBeVisible()

    fireEvent.click(screen.getByTestId('agent-panel-collapse'))
    expect(screen.queryByTestId('thread-scroll')).toBeNull()
    words(' and the rest')
    fireEvent.click(within(status()).getByRole('button', { name: 'Open' }))
    expect(await screen.findByText('Buffered output and the rest')).toBeVisible()

    fireEvent.click(screen.getByTestId('agent-panel-collapse'))
    fireEvent.click(stop())
    await waitFor(() => expect(daemon.sent('/sessions/live/cancel')).toHaveLength(1))
    await waitFor(() => expect(status()).toHaveTextContent('Stopped'))
    expect(within(status()).queryByRole('button', { name: 'Stop' })).toBeNull()
  })

  it('says that it finished while nobody looked, until somebody has', async () => {
    useUIStore.setState({ activeSessionId: 'live' })
    fakeDaemon()
    const { emit } = mount(<Sheet />)
    const chunk = (data: object) => emit('agent.chunk', { session_id: 'live', run_id: 'r', ...data })
    chunk({ kind: 'tool_start', step_id: 't', tool_name: 'weft_tag', step_label: 'Tag the posters' })
    expect(status()).toHaveTextContent('Tag the posters')
    chunk({ kind: 'done' })
    expect(status()).toHaveTextContent('Done')
    fireEvent.click(within(status()).getByRole('button', { name: 'Look' }))
    expect(screen.getByTestId('thread-scroll')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('agent-panel-collapse'))
    expect(screen.queryByTestId('agent-status')).toBeNull()
  })

  it('can be watched and stopped from the list of what is going on', async () => {
    const item = { id: 'r1', kind: 'chat', title: 'Tidy posters', status: 'running', note: 'Reading the library', session_id: 'other', asset_ids: [], needs_you: false, read: true, created_at: new Date().toISOString() }
    const daemon = fakeDaemon(({ path }) => {
      if (path.startsWith('/api/v1/agent/activity')) return { items: [item], active: 1, unread: 0 }
      if (path.endsWith('/cancel')) return { cancelled: true, session_id: 'other' }
    })
    mount(<Sheet />)
    // It runs in another conversation, and the box says so.
    expect(await screen.findByTestId('agent-status')).toHaveTextContent('In the background: Reading the library')
    fireEvent.click(screen.getByTestId('agent-figure'))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop: Tidy posters' }))
    await waitFor(() => expect(daemon.sent('/sessions/other/cancel')).toHaveLength(1))

    fireEvent.click(within(screen.getByTestId('agent-activity')).getByRole('button', { name: /^Tidy posters/ }))
    expect(useUIStore.getState()).toMatchObject({ activeSessionId: 'other', agentPanel: 'thread' })
  })

  it('picks up a conversation that is already running, can stop it, and asks the same again', async () => {
    useUIStore.setState({ activeSessionId: 'hyd', agentDocked: true })
    let cancelled = false
    let runs = 1
    const daemon = fakeDaemon(({ path }) => {
      if (path.endsWith('/sessions/hyd/status')) {
        return {
          session_id: 'hyd', run_id: `run-${runs}`, active: !cancelled, goal: 'Split the PRD', last_prompt: 'Split the PRD',
          phase: cancelled ? 'cancelled' : 'thinking', status: cancelled ? 'cancelled' : 'running',
          started_at: new Date(Date.now() - 65_000).toISOString(),
          steps: [{ id: 'read', kind: 'step', label: 'Read the document', status: 'ok', duration_ms: 95 }], artifacts: [],
        }
      }
      if (path === '/api/v1/agent/sessions/hyd') return { id: 'hyd', status: cancelled ? 'cancelled' : 'running', messages: [{ id: 'u', role: 'user', content_markdown: 'Split the PRD' }] }
      if (path.endsWith('/sessions/hyd/cancel')) { cancelled = true; return { cancelled: true, session_id: 'hyd', run_id: 'run-1', status: 'cancelled' } }
      if (path.endsWith(':prompt')) { cancelled = false; runs += 1; return Response.json({ session: { id: 'hyd', status: 'running' }, run_id: `run-${runs}` }, { status: 202 }) }
    })
    const { emit } = mount(<AgentThreadView />)

    // Nothing was streamed to this window: all of this comes from the status.
    await waitFor(() => expect(status()).toHaveTextContent('Thinking it through'))
    expect(status()).toHaveTextContent(/1:0\d/)
    fireEvent.click(await screen.findByRole('button', { name: 'Execution steps · 1' }))
    expect(screen.getByTestId('agent-run-step-read')).toHaveTextContent('Read the document')

    const chunk = (data: object) => emit('agent.chunk', { session_id: 'hyd', run_id: 'run-1', ...data })
    chunk({ kind: 'phase', phase: 'context', step_label: 'Assemble context' })
    expect(status()).toHaveTextContent('Looking at what you gave me')
    // A change of phase is not a step of its own.
    expect(screen.getByRole('button', { name: 'Execution steps · 1' })).toBeInTheDocument()
    chunk({ kind: 'tool_start', step_id: 't1', tool_name: 'task_manage', step_label: 'Create the release task' })
    expect(screen.getByTestId('agent-run-step-t1')).toHaveAttribute('data-status', 'running')
    chunk({ kind: 'tool', step_id: 't1', tool_name: 'task_manage', step_label: 'Create the release task', step_status: 'ok', duration_ms: 128, artifacts: [{ id: 'tsk_42', kind: 'task', title: 'Publish Beta', action: 'created' }] })
    expect(screen.getByTestId('agent-run-step-t1')).toHaveAttribute('data-status', 'ok')
    expect(screen.getByTestId('agent-run-artifact-task-tsk_42')).toHaveTextContent('Publish Beta')

    fireEvent.click(stop())
    await waitFor(() => expect(screen.getByTestId('agent-run-timeline')).toHaveAttribute('data-phase', 'cancelled'))
    expect(daemon.sent('/sessions/hyd/cancel')).toHaveLength(1)

    fireEvent.click(screen.getByTestId('agent-run-retry-btn'))
    await waitFor(() => expect(daemon.sent('/sessions/hyd:prompt').map((call) => call.body?.prompt)).toEqual(['Split the PRD']))

    // A run that fails says why and offers the same question again.
    emit('agent.chunk', { session_id: 'hyd', run_id: 'run-2', kind: 'error', error: 'Model rate limit' })
    await waitFor(() => expect(screen.getByTestId('agent-run-timeline')).toHaveAttribute('data-phase', 'error'))
    expect(screen.getByTestId('agent-run-error')).toBeVisible()
    fireEvent.click(screen.getByTestId('agent-run-retry-btn'))
    await waitFor(() => expect(daemon.sent('/sessions/hyd:prompt')).toHaveLength(2))
  })
})
