import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload } from '../../api/sse'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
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
      expect(input).toHaveValue('Use ')
      expect(screen.getByRole('button', { name: `Remove ${item.title}` })).toBeVisible()
    }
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
    expect(post).toHaveBeenCalledWith('/api/v1/acp/sessions/s:prompt', { prompt: 'Compare sizes next', async: true, queue: true, locale: 'en' })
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
      Response.json(String(url).endsWith(':cancel') ? { cancelled: true } : { items: [] }))
    useUIStore.setState({ activeSessionId: 'live' })
    const chunk = (delta: string) => act(() => handleSSEPayload('agent.chunk', JSON.stringify({ session_id: 'live', kind: 'text', delta }), qc))
    chunk('Buffered output')
    const view = mount(<FloatingAgentBar />, qc)
    fireEvent.click(await screen.findByRole('button', { name: 'View live output' }))
    expect(useUIStore.getState().rightDrawerPeeking).toBe(true)
    view.rerender(<QueryClientProvider client={qc}><AgentThreadView selectedAssetId={null} /></QueryClientProvider>)
    expect(await screen.findByText('Buffered output')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }))
    expect(await screen.findByText('Generation stopped')).toBeVisible()
    chunk('Next turn')
    act(() => useUIStore.getState().setRightDrawerPeeking(false))
    view.rerender(<QueryClientProvider client={qc}><FloatingAgentBar /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Stop generating' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'View live output' })).toBeNull())
    expect(requests.mock.calls.filter(([url]) => String(url).endsWith('/live:cancel'))).toHaveLength(2)
  })

  it.each([['sync.status', 'peers'], ['sync.conflict', 'conflicts']])('invalidates runtime and sync data for %s', (type, key) => {
    const qc = createStudioQueryClient()
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    handleSSEPayload(type, '{}', qc)
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['runtime', 'info'] }], [{ queryKey: ['sync', key] }]])
  })
})
