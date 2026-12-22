import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload } from '../../api/sse'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useAgentRunStore } from '../../state/agentRunStore'
import { useUIStore } from '../../state/ui'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { registerBuildDocInserter, type BuildDocInsertResult } from '../build/buildDocInsert'
import { AGENT_MENTION_QUERY_KEY } from './agentMentionData'
import { AgentThreadView } from './AgentThreadView'
import { FloatingAgentBar } from './FloatingAgentBar'

function mount(component: ReactNode, qc = createStudioQueryClient()) {
  return render(<QueryClientProvider client={qc}>{component}</QueryClientProvider>)
}
const draft = {
  taskId: 'task', taskTitle: 'Audit typography', priority: 'p1', topicName: 'Design', moduleName: 'Layout',
  prompt: 'Review the samples', attachedAssets: [{ id: 'old', title: 'Old reference' }], agentId: 'first',
}
const agents = ['first', 'second'].map((id) => ({ id, slug: id, name: id, kind: 'byok', enabled: true }))
const entities = ['asset', 'task', 'module', 'topic', 'project', 'tag'].map((kind) => ({
  kind, id: kind, title: `Linked ${kind}`, thumbUrl: kind === 'asset' ? '/thumb.png' : undefined,
}))

beforeEach(() => {
  setStudioLocale('en')
  useAgentRunStore.getState().clearRun()
  useUIStore.setState({
    stagedDispatch: null, dispatchingTaskId: null, activeSessionId: null, activeAgentId: 'first',
    agentStreaming: false, inspectorTab: 'details', rightDrawerMode: 'collapsed', rightDrawerPeeking: false,
    inspectorOpen: false, aiDockTab: 'thread', floatingComposerOpen: false, agentFocusNonce: 0,
    agentContextPrompt: null, selectedAssetId: null, daemonReadonly: false,
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('M15 agent composer and dispatch', () => {
  it.each(['floating', 'drawer'])('attaches all six entity kinds in the %s composer without inserting URLs', async (surface) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ items: [] }))
    const qc = createStudioQueryClient()
    qc.setQueryData(AGENT_MENTION_QUERY_KEY, entities)
    mount(surface === 'floating' ? <FloatingAgentBar /> : <AgentThreadView selectedAssetId={null} />, qc)
    const input = screen.getByTestId(surface === 'floating' ? 'floating-agent-input' : 'drawer-thread-input') as HTMLTextAreaElement
    for (const item of entities) {
      fireEvent.change(input, { target: { value: `Use @${item.kind}` } })
      fireEvent.click(await screen.findByTestId(`agent-mention-option-${item.kind}-${item.id}`))
      expect(input).toHaveValue(`Use @${item.title} `)
      expect(input.value).not.toContain('weft://')
      expect(screen.getByTestId('composer-inline-mention')).toHaveTextContent(`@${item.title}`)
    }
    // Clear the inline mention text so all 6 attached entities show cleanly in the hovering island
    fireEvent.change(input, { target: { value: 'Hi' } })
    input.setSelectionRange(0, 2)
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.getByText('Linked tag')).toBeVisible()
    input.setSelectionRange(0, 0)
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.queryByText('Linked tag')).toBeNull()
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(screen.queryByText('Linked project')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Linked asset' }))
    expect(screen.queryByText('Linked asset')).toBeNull()
    fireEvent.change(input, { target: { value: 'See @[Reference](weft://asset/ref)' } })
    expect(input).toHaveValue('See ')
    expect(screen.getByText('Reference')).toBeVisible()
  })

  it('cancels with Escape and submits the edited agent, assets and skill only on confirmation', async () => {
    const post = vi.fn()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (init?.method === 'POST') {
        post(String(input), JSON.parse(String(init.body)))
        return Response.json({ task, session: { id: 'sid', status: 'running', agent_id: 'second' }, async: true }, { status: 202 })
      }
      return Response.json({ items: String(input).endsWith('/acp/agents') ? agents : [] })
    })
    const task = { id: 'task' }
    const qc = createStudioQueryClient()
    qc.setQueryData(AGENT_MENTION_QUERY_KEY, entities)
    mount(<FloatingAgentBar />, qc)
    act(() => useUIStore.getState().stageTaskDispatch(draft))
    fireEvent.keyDown(screen.getByTestId('dispatch-prompt'), { key: 'Escape' })
    expect(screen.queryByTestId('dispatch-confirm-bar')).toBeNull()
    expect(post).not.toHaveBeenCalled()

    act(() => useUIStore.getState().stageTaskDispatch(draft))
    const input = screen.getByTestId('dispatch-prompt')
    expect(input).toHaveFocus()
    expect(screen.getByTestId('dispatch-confirm-bar')).toHaveTextContent('P1')
    expect(screen.getByText('Layout')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Old reference' }))
    fireEvent.change(input, { target: { value: 'Check @asset' } })
    fireEvent.click(await screen.findByTestId('agent-mention-option-asset-asset'))
    fireEvent.change(input, { target: { value: 'Check /tag' } })
    fireEvent.click(await screen.findByTestId('agent-slash-option-tag'))
    fireEvent.click(screen.getByTestId('dispatch-agent'))
    fireEvent.click(await screen.findByRole('option', { name: 'second' }))
    expect(input).toHaveValue('Check ')
    expect(post).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(post).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(useUIStore.getState().activeSessionId).toBe('sid'))
    expect(post.mock.calls).toEqual([['/api/v1/tasks/task:run-agent', {
      agent_id: 'second', asset_ids: ['asset'], async: true, locale: 'en', prompt_override: '/auto-tagger\nCheck',
    }]])
    expect(useUIStore.getState().stagedDispatch).toBeNull()
  })

  it('keeps a staged dispatch blocked while the agent catalog is unavailable', async () => {
    const post = vi.fn()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (init?.method === 'POST') {
        post(String(input))
        return Response.json({ session: { id: 'unexpected' }, async: true }, { status: 202 })
      }
      if (String(input).endsWith('/acp/agents')) {
        return Response.json({ error: 'agent catalog unavailable' }, { status: 503 })
      }
      return Response.json({ items: [] })
    })

    mount(<FloatingAgentBar />)
    expect(await screen.findByTestId('floating-agent-query-error')).toBeVisible()
    act(() => useUIStore.getState().stageTaskDispatch(draft))

    expect(await screen.findByTestId('dispatch-agent-query-error')).toBeVisible()
    expect(screen.getByRole('button', { name: agentCopy('en', 'confirm') })).toBeDisabled()
    fireEvent.click(screen.getByTestId('dispatch-prompt'))
    fireEvent.keyDown(screen.getByTestId('dispatch-prompt'), { key: 'Enter' })
    expect(post).not.toHaveBeenCalled()
    expect(useUIStore.getState().stagedDispatch).toEqual(draft)
  })
})

describe('Session-scoped live turns', () => {
  it('shows steps, markdown deltas and actionable proposals, queues a follow-up, then reconciles saved turns', async () => {
    useUIStore.setState({ activeSessionId: 's' })
    const qc = createStudioQueryClient()
    const post = vi.fn()
    const proposal = { id: 'p1', title: 'Add a label', summary: 'Use the design tag', applied: false }
    const user = { id: 'user', role: 'user', content_markdown: '<p>See @[Grid](weft://project/grid)</p><script>bad()</script>' }
    const saved = { id: 'answer', role: 'assistant', content_markdown: '**Final** text', proposals: [proposal], run_id: 'run' }
    let completed = false
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = String(url)
      if (init?.method === 'POST') {
        post(path, JSON.parse(String(init.body)))
        if (path.endsWith(':prompt')) return Response.json({ session: { id: 's', status: 'running' }, queued: true, queued_count: 1 }, { status: 202 })
        return Response.json({ applied_proposal_id: 'p1', run: { id: 'run' } })
      }
      if (path.includes('/agent/runs?')) return Response.json({ items: [{ id: 'run', proposals: [proposal] }] })
      if (path.endsWith('/agent/sessions/s')) return Response.json({
        id: 's', status: completed ? 'completed' : 'running', messages: completed ? [user, saved] : [user],
      })
      return Response.json({ items: [] })
    })
    mount(<AgentThreadView selectedAssetId={null} />, qc)
    expect(await screen.findByText('Grid')).toBeVisible()
    expect(document.body.textContent).not.toMatch(/weft:\/\/|<p>|bad\(\)/)
    const emit = (type: string, data: object) => act(() => handleSSEPayload(type, JSON.stringify({ session_id: 's', ...data }), qc))
    emit('agent.chunk', { kind: 'step', step_id: 'load', step_label: 'Load context', step_status: 'running' })
    const detail = await screen.findByRole('button', { name: /Execution steps/ })
    expect(detail).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(detail)
    expect((await screen.findByText('Load context')).closest('li')).toHaveAttribute('data-state', 'running')
    emit('agent.chunk', { kind: 'step', step_id: 'load', step_status: 'done' })
    emit('agent.chunk', { kind: 'tool', tool_name: 'Search references' })
    await waitFor(() => expect(screen.getByText('Load context').closest('li')).toHaveAttribute('data-state', 'done'))
    const timeline = screen.getByRole('button', { name: /Execution steps/ })
    fireEvent.click(timeline)
    expect(screen.queryByText('Search references')).toBeNull()
    fireEvent.click(timeline)
    expect(screen.getByText('Search references')).toBeVisible()
    emit('agent.chunk', { kind: 'text', delta: '**Final**' })
    const bubble = screen.getByTestId('agent-streaming-bubble')
    expect((await within(bubble).findByText('Final')).tagName).toBe('STRONG')
    emit('agent.chunk', { kind: 'text', delta: ' text' })
    emit('agent.chunk', { kind: 'proposal', proposals: [proposal] })
    await waitFor(() => expect(bubble).toHaveTextContent('Final text'))
    fireEvent.click(await within(bubble).findByRole('button', { name: /apply/i }))
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/v1/agent/runs/run:apply-proposal', { proposal_id: 'p1' }))
    const input = screen.getByTestId('drawer-thread-input')
    expect(input).toBeEnabled()
    fireEvent.change(input, { target: { value: 'Compare sizes next' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByText('Queued follow-ups (1)')).toBeVisible()
    expect(post).toHaveBeenCalledWith('/api/v1/acp/sessions/s:prompt', { asset_ids: [], prompt: 'Compare sizes next', async: true, queue: true, locale: 'en' })
    emit('agent.status', { session_id: 'unrelated', status: 'completed' })
    expect(screen.getByRole('button', { name: 'Stop generating' })).toBeEnabled()
    completed = true
    emit('agent.status', { status: 'completed', message_id: 'answer', queued_count: 0 })
    await screen.findByTestId('thread-copy-answer')
    expect(screen.queryByTestId('agent-streaming-bubble')).toBeNull()
    expect(screen.getAllByText('Final')).toHaveLength(1)
    expect(screen.queryByText(/Queued follow-ups/)).toBeNull()
    expect(screen.getByRole('button', { name: /Execution steps/ })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByRole('button', { name: /Execution steps/ }))
    expect(screen.getByText('Search references').closest('li')).toHaveAttribute('data-state', 'done')
  })

  it('preserves a completed turn received before the prompt acknowledgement and starts the next turn separately', async () => {
    const qc = createStudioQueryClient()
    let acknowledge!: (response: Response) => void
    const response = new Promise<Response>((resolve) => { acknowledge = resolve })
    const post = vi.fn()
    let persisted = false
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).endsWith(':prompt')) {
        post(JSON.parse(String(init?.body)))
        return response
      }
      if (String(url).endsWith('/agent/sessions/race')) return Response.json({
        id: 'race', status: persisted ? 'completed' : 'idle', messages: persisted ? [
          { id: 'saved', role: 'assistant', content_markdown: 'First reply' },
        ] : [],
      })
      return Response.json({ items: [] })
    })
    useUIStore.setState({ activeSessionId: 'race' })
    mount(<AgentThreadView selectedAssetId={null} />, qc)
    const input = screen.getByTestId('drawer-thread-input')
    fireEvent.change(input, { target: { value: 'Start' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    const emit = (type: string, data: object) => act(() => handleSSEPayload(type, JSON.stringify({ session_id: 'race', ...data }), qc))
    emit('agent.chunk', { kind: 'text', delta: 'First reply' })
    expect(await screen.findByTestId('agent-streaming-bubble')).toHaveTextContent('First reply')
    persisted = true
    emit('agent.status', { status: 'completed' })
    await act(async () => acknowledge(Response.json({ session: { id: 'race', status: 'running' } }, { status: 202 })))
    await screen.findByTestId('thread-copy-saved')
    expect(screen.queryByRole('button', { name: 'Stop generating' })).toBeNull()
    emit('agent.chunk', { kind: 'text', delta: 'Second reply' })
    const next = await screen.findByTestId('agent-streaming-bubble')
    expect(next).toHaveTextContent('Second reply')
    expect(next).not.toHaveTextContent('First reply')
    expect(screen.getAllByText('First reply')).toHaveLength(1)
  })

  it('retains background output across drawer mounts and stops the active session from either surface', async () => {
    const qc = createStudioQueryClient()
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      Response.json(String(url).endsWith('/cancel') ? { cancelled: true, session_id: 'live', status: 'cancelled' } : { items: [] }))
    useUIStore.setState({ activeSessionId: 'live' })
    const chunk = (delta: string) => act(() => handleSSEPayload('agent.chunk', JSON.stringify({ session_id: 'live', kind: 'text', delta }), qc))
    chunk('Buffered output')
    const view = mount(<FloatingAgentBar />, qc)
    fireEvent.click(await screen.findByRole('button', { name: 'View live output' }))
    expect(useUIStore.getState().rightDrawerMode).toBe('pinned')
    expect(useUIStore.getState().inspectorOpen).toBe(true)
    view.rerender(<QueryClientProvider client={qc}><AgentThreadView selectedAssetId={null} /></QueryClientProvider>)
    expect(await screen.findByText('Buffered output')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }))
    expect(await screen.findByText('Generation stopped')).toBeVisible()
    chunk('Next turn')
    act(() => useUIStore.getState().setRightDrawerMode('collapsed'))
    view.rerender(<QueryClientProvider client={qc}><FloatingAgentBar /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Stop generating' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'View live output' })).toBeNull())
    expect(requests.mock.calls.filter(([url]) => String(url).endsWith('/live/cancel'))).toHaveLength(2)
  })

  it('hydrates an in-flight backend run from session status, streams phase/tool/artifact events to store and timeline, and supports cancel + retry', async () => {
    setStudioLocale('zh-CN')
    useUIStore.setState({ activeSessionId: 'sess-hyd' })
    const qc = createStudioQueryClient()
    const calls: Array<{ url: string; method?: string; body?: unknown }> = []
    let cancelled = false
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = String(url)
      calls.push({ url: path, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      if (path.endsWith('/agent/sessions/sess-hyd/status')) {
        return Response.json({
          session_id: 'sess-hyd',
          run_id: 'run-hyd-1',
          active: !cancelled,
          goal: '整理 LaunchPad PRD 并拆解任务',
          last_prompt: '整理 LaunchPad PRD 并拆解任务',
          agent_name: 'Weft Native',
          phase: cancelled ? 'cancelled' : 'thinking',
          status: cancelled ? 'cancelled' : 'running',
          started_at: new Date(Date.now() - 1800).toISOString(),
          steps: [{ id: 's-ctx', kind: 'phase', label: '读取当前项目文档', status: 'ok', duration_ms: 95 }],
          artifacts: [],
        })
      }
      if (path.endsWith('/agent/sessions/sess-hyd/cancel')) {
        cancelled = true
        return Response.json({ cancelled: true, session_id: 'sess-hyd', run_id: 'run-hyd-1', status: 'cancelled' })
      }
      if (path.endsWith(':prompt')) {
        return Response.json({ session: { id: 'sess-hyd', status: 'running' }, run_id: 'run-retry-2' }, { status: 202 })
      }
      if (path.endsWith('/agent/sessions/sess-hyd')) {
        return Response.json({ id: 'sess-hyd', status: 'running', messages: [{ id: 'u-hyd', role: 'user', content_markdown: '整理 LaunchPad PRD 并拆解任务' }] })
      }
      return Response.json({ items: [] })
    })

    mount(<AgentThreadView selectedAssetId={null} />, qc)

    // Hydrated live run is immediately visible in timeline AND session bar!
    const timeline = await screen.findByTestId('agent-run-timeline')
    expect(timeline).toHaveAttribute('data-phase', 'thinking')
    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('思考规划')
    expect(screen.getByTestId('agent-run-goal')).toHaveTextContent('整理 LaunchPad PRD 并拆解任务')
    expect(screen.getByTestId('agent-session-running-dot')).toBeVisible()
    expect(screen.getByTestId('agent-session-running-badge')).toHaveTextContent('思考规划')

    const emit = (type: string, data: object) => act(() => handleSSEPayload(type, JSON.stringify({ session_id: 'sess-hyd', run_id: 'run-hyd-1', ...data }), qc))

    // Phase chunks transition run.phase without injecting synthetic phase:* steps
    emit('agent.chunk', { kind: 'phase', phase: 'context', step_label: 'Assemble context' })
    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('整理上下文')
    emit('agent.chunk', { kind: 'phase', phase: 'thinking', step_label: 'Planning response' })
    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('思考规划')
    expect(useAgentRunStore.getState().runsBySession['sess-hyd']?.steps.some((st) => st.id.startsWith('phase:'))).toBe(false)

    const toggleSteps = screen.getByTestId('agent-run-steps-toggle')
    expect(toggleSteps).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggleSteps)
    // Tool start -> tool result with duration + artifact -> synced to store & UI
    emit('agent.chunk', { kind: 'tool_start', step_id: 't1', tool_name: 'task_manage', step_label: '创建发布任务', args_summary: 'action=create, title=Publish Beta' })
    expect(await screen.findByTestId('agent-run-step-t1')).toHaveAttribute('data-status', 'running')
    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('执行工具')
    expect(useAgentRunStore.getState().runsBySession['sess-hyd']?.phase).toBe('tools')

    emit('agent.chunk', {
      kind: 'tool_result',
      step_id: 't1',
      tool_name: 'task_manage',
      step_label: '创建发布任务',
      status: 'ok',
      duration_ms: 128,
      result_preview: '{"task_id":"tsk_42"}',
      artifact: { id: 'tsk_42', kind: 'task', title: 'Publish Beta', action: 'created' },
    })
    await waitFor(() => expect(screen.getByTestId('agent-run-step-t1')).toHaveAttribute('data-status', 'ok'))
    expect(screen.getByTestId('agent-run-step-t1')).toHaveTextContent('128ms')
    expect(screen.getByTestId('agent-run-artifact-task-tsk_42')).toHaveTextContent('Publish Beta')
    expect(useAgentRunStore.getState().runsBySession['sess-hyd']?.artifacts).toHaveLength(1)

    // Cancel via AgentRunTimeline Stop button calls real /cancel endpoint
    fireEvent.click(screen.getByTestId('agent-run-stop-btn'))
    await waitFor(() => expect(screen.getByTestId('agent-run-timeline')).toHaveAttribute('data-phase', 'cancelled'))
    expect(calls.some((c) => c.url.endsWith('/agent/sessions/sess-hyd/cancel') && c.method === 'POST')).toBe(true)
    expect(screen.getByTestId('agent-run-phase-pill')).toHaveTextContent('已取消')

    // 1-click Retry re-dispatches exact prompt cleanly
    fireEvent.click(screen.getByTestId('agent-run-retry-btn'))
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/acp/sessions/sess-hyd:prompt'))).toBe(true))
    const retryCall = calls.find((c) => c.url.endsWith('/acp/sessions/sess-hyd:prompt'))
    expect((retryCall?.body as { prompt?: string })?.prompt).toBe('整理 LaunchPad PRD 并拆解任务')

    // Error event displays failure banner and allows 1-click Retry
    emit('agent.chunk', { kind: 'error', run_id: 'run-retry-2', error: 'Model rate limit' })
    await waitFor(() => expect(screen.getByTestId('agent-run-timeline')).toHaveAttribute('data-phase', 'error'))
    expect(screen.getByTestId('agent-run-error')).toBeVisible()
    const beforeRetries = calls.filter((c) => c.url.endsWith('/acp/sessions/sess-hyd:prompt')).length
    fireEvent.click(screen.getByTestId('agent-run-retry-btn'))
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/acp/sessions/sess-hyd:prompt'))).toHaveLength(beforeRetries + 1))
  })

  it.each([['sync.status', 'peers'], ['sync.conflict', 'conflicts']])('invalidates runtime and sync data for %s', (type, key) => {
    const qc = createStudioQueryClient()
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    handleSSEPayload(type, '{}', qc)
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['runtime', 'info'] }], [{ queryKey: ['sync', key] }]])
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 2A · agent replies → the open document, and format-aware presets
// ---------------------------------------------------------------------------
describe('Insert to doc · assistant replies with SVG, weft-ui cards and LaTeX', () => {
  const REPLY = [
    'Here is the diagram:',
    '',
    '```svg',
    '<svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg>',
    '```',
    '',
    '```weft-ui',
    '{"type":"metrics","items":[{"label":"Users","value":"1.2k"}]}',
    '```',
    '',
    '$$',
    'x^2 + y^2 = z^2',
    '$$',
  ].join('\n')
  const OPEN_DOC = { projectId: 'prj_1', title: 'Roadmap', frontmatterEntries: [], linkedAssetsCount: 0 }
  let unregister = () => {}

  function mockSession(reply = REPLY) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const path = String(url)
      if (path.endsWith('/agent/sessions/s')) {
        return Response.json({
          id: 's',
          status: 'completed',
          messages: [
            { id: 'u1', role: 'user', content_markdown: 'Draw it' },
            { id: 'a1', role: 'assistant', content_markdown: reply },
          ],
        })
      }
      return Response.json({ items: [] })
    })
    useUIStore.setState({ activeSessionId: 's' })
  }
  const openDoc = (result: BuildDocInsertResult = 'inserted') => {
    const insert = vi.fn((_md: string): BuildDocInsertResult => result)
    unregister = registerBuildDocInserter('prj_1', insert)
    act(() => useUIStore.setState({ activeBuildDocument: OPEN_DOC }))
    return insert
  }

  afterEach(() => {
    unregister()
    unregister = () => {}
    useUIStore.setState({ activeBuildDocument: null, toasts: [] })
  })

  it('offers the action only while /build has a document open, never on user messages, never when read-only', async () => {
    mockSession()
    mount(<AgentThreadView selectedAssetId={null} />)
    await screen.findByTestId('thread-copy-a1')
    expect(screen.queryByTestId('thread-insert-doc-a1')).toBeNull()

    openDoc()
    const button = await screen.findByTestId('thread-insert-doc-a1')
    expect(button).toHaveAccessibleName('Insert to doc')
    expect(screen.queryByTestId('thread-insert-doc-u1')).toBeNull()

    act(() => useUIStore.setState({ daemonReadonly: true }))
    expect(screen.queryByTestId('thread-insert-doc-a1')).toBeNull()
    act(() => useUIStore.setState({ daemonReadonly: false, activeBuildDocument: null }))
    expect(screen.queryByTestId('thread-insert-doc-a1')).toBeNull()
  })

  it('appends the whole reply — fences and formulas intact — and confirms with a toast naming the document', async () => {
    mockSession()
    mount(<AgentThreadView selectedAssetId={null} />)
    const insert = openDoc()
    fireEvent.click(await screen.findByTestId('thread-insert-doc-a1'))
    expect(insert).toHaveBeenCalledTimes(1)
    const markdown = insert.mock.calls[0][0]
    expect(markdown).toBe(REPLY)
    expect(markdown).toContain('```svg')
    expect(markdown).toContain('```weft-ui')
    expect(markdown).toContain('$$\nx^2 + y^2 = z^2\n$$')
    expect(useUIStore.getState().toasts.at(-1)).toMatchObject({ tone: 'success', title: 'Inserted into “Roadmap”' })
  })

  it('inserts what the thread shows: legacy HTML excerpts are stripped, code stays literal', async () => {
    mockSession('<p>Intro</p><script>bad()</script>\n\n```html-preview\n<p>kept <b>literal</b></p>\n```')
    mount(<AgentThreadView selectedAssetId={null} />)
    const insert = openDoc()
    fireEvent.click(await screen.findByTestId('thread-insert-doc-a1'))
    const markdown = insert.mock.calls[0][0]
    expect(markdown).not.toMatch(/<p>Intro|bad\(\)|<script/)
    expect(markdown).toContain('```html-preview\n<p>kept <b>literal</b></p>\n```')
  })

  it('explains why it could not insert (read-only editor / no editor) instead of failing silently', async () => {
    mockSession()
    mount(<AgentThreadView selectedAssetId={null} />)
    openDoc('readonly')
    fireEvent.click(await screen.findByTestId('thread-insert-doc-a1'))
    expect(useUIStore.getState().toasts.at(-1)).toMatchObject({ tone: 'error', title: 'This document is read-only' })

    unregister() // the editor went away between the click target appearing and the click
    unregister = () => {}
    fireEvent.click(screen.getByTestId('thread-insert-doc-a1'))
    expect(useUIStore.getState().toasts.at(-1)).toMatchObject({ tone: 'error', title: 'Open a document in Build first' })
  })

  it('speaks zh-CN', async () => {
    setStudioLocale('zh-CN')
    mockSession()
    mount(<AgentThreadView selectedAssetId={null} />)
    openDoc()
    const button = await screen.findByTestId('thread-insert-doc-a1')
    expect(button).toHaveAccessibleName('插入文档')
    fireEvent.click(button)
    expect(useUIStore.getState().toasts.at(-1)?.title).toBe('已插入「Roadmap」')
  })
})

describe('Visual prompt presets and slash hints', () => {
  it('mounts structured output-format chips without dumping raw schema text into the composer and appends instructions on send', async () => {
    const requests: Array<{ url: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (init?.method === 'POST') {
        requests.push({ url, body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined })
        if (url === '/api/v1/agent/sessions') return Response.json({ id: 'sess_fmt', status: 'running' })
        if (url.endsWith(':prompt')) return Response.json({ session: { id: 'sess_fmt', status: 'running' } }, { status: 202 })
      }
      return Response.json({ items: [] })
    })
    mount(<AgentThreadView selectedAssetId={null} />)
    expect(within(screen.getByTestId('agent-starter-prompts')).getAllByRole('button')).toHaveLength(3)
    fireEvent.click(screen.getByTestId('drawer-format-btn'))
    const presets = within(screen.getByTestId('drawer-format-menu')).getAllByRole('menuitemradio')
    expect(presets.map((b) => b.textContent)).toEqual(['SVG diagram', 'Metrics card', 'LaTeX math'])

    const input = screen.getByTestId('drawer-thread-input') as HTMLTextAreaElement
    fireEvent.click(screen.getByTestId('drawer-format-option-svg'))
    expect(screen.getByTestId('output-format-chip-svg')).toHaveTextContent('Format: SVG diagram')
    expect(input.value).toBe('')
    expect(input).toHaveFocus()

    fireEvent.click(screen.getByTestId('drawer-format-btn'))
    fireEvent.click(screen.getByTestId('drawer-format-option-card'))
    expect(screen.getByTestId('output-format-chip-card')).toHaveTextContent('Format: Metrics card')
    expect(screen.queryByTestId('output-format-chip-svg')).toBeNull()
    expect(input.value).toBe('')

    fireEvent.click(screen.getByTestId('drawer-format-btn'))
    fireEvent.click(screen.getByTestId('drawer-format-option-math'))
    expect(screen.getByTestId('output-format-chip-math')).toHaveTextContent('Format: LaTeX math')
    expect(input.value).toBe('')

    fireEvent.change(input, { target: { value: 'Derive Bayes rule' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      const promptReq = requests.find((r) => r.url.endsWith(':prompt'))
      expect(String(promptReq?.body?.prompt)).toContain('Derive Bayes rule')
      expect(String(promptReq?.body?.prompt)).toContain('$$…$$')
    })
  })

  it('disables the presets while the daemon is read-only and follows the locale', () => {
    setStudioLocale('zh-CN')
    useUIStore.setState({ daemonReadonly: true })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ items: [] }))
    mount(<AgentThreadView selectedAssetId={null} />)
    expect(screen.getByTestId('drawer-format-btn')).toBeDisabled()
    expect(screen.getByTestId('drawer-format-btn')).toHaveAccessibleName('输出格式')
  })

  it.each([
    ['diagram', 'svg'],
    ['chart', 'card'],
    ['math', 'math'],
  ])('/%s attaches a clean output-format chip while keeping the user text clean', async (id, fmt) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ items: [] }))
    mount(<AgentThreadView selectedAssetId={null} />)
    const input = screen.getByTestId('drawer-thread-input') as HTMLTextAreaElement

    fireEvent.change(input, { target: { value: `/${id}` } })
    const option = await screen.findByTestId(`agent-slash-option-${id}`)
    expect(option).toHaveTextContent(`/${id}`)
    fireEvent.click(option)
    await waitFor(() => expect(screen.getByTestId(`output-format-chip-${fmt}`)).toBeInTheDocument())
    expect(input.value).toBe('')

    fireEvent.change(input, { target: { value: 'the Q3 plan /' + id } })
    fireEvent.click(await screen.findByTestId(`agent-slash-option-${id}`))
    await waitFor(() => expect(screen.getByTestId(`output-format-chip-${fmt}`)).toBeInTheDocument())
    expect(input.value).toBe('the Q3 plan ')
  })
})
