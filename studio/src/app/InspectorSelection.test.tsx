import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AgentDraftProvider } from '../features/ai/AgentDraftProvider'
import { useAgentThreadDraft } from '../features/ai/useAgentThreadDraft'
import { TaskDetailModal } from '../features/tasks/TaskDetailModal'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { InspectorContent, InspectorProvider } from './InspectorSelection'
import { RightDrawerHost } from './RightDrawerHost'

beforeEach(() => {
  useUIStore.setState({
    agentLocked: false, inspectorTab: 'details', rightDrawerMode: 'collapsed', inspectorOpen: false,
    activeSessionId: null, agentStreaming: false, leftDrawerWidth: 216, sidebarCollapsed: false,
  })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    const data = String(input).endsWith('/tasks/t1')
      ? { id: 't1', agent_runs: [{ session_id: 's1', agent_id: 'reviewer', status: 'completed', created_at: '2026-01-01' }] }
      : { items: [] }
    return Response.json(data)
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useUIStore.setState({ agentLocked: false, activeSessionId: null })
})

function DraftProbe() {
  const { reply, entities, setReply } = useAgentThreadDraft(null)
  return <button data-testid="probe" onClick={() => setReply('draft')}>{reply}/{entities.map(e => e.id).join(',')}</button>
}

function fixture(detail: React.ReactNode, client = createStudioQueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/tasks']}>
        <AgentDraftProvider>
          <InspectorProvider>
            <DraftProbe />
            {detail}
            <RightDrawerHost isLibraryRoute={false} urlParams={{}} />
          </InspectorProvider>
        </AgentDraftProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

it('mounts the task editor in the rail, preserves unsaved edits across tabs and collapse, and opens the recorded session', async () => {
  const update = vi.fn().mockRejectedValue(new Error('offline'))
  const close = vi.fn()
  fixture(<TaskDetailModal open task={{
    id: 't1', title: 'Initial', assignee_kind: 'user', priority: 'p1', status: 'todo',
    created_at: '', updated_at: '', sort_order: 0, project_id: 'existing', asset_ids: ['unknown'],
  }} agents={[]} topics={[]} readOnly={false} onCreate={vi.fn()} onUpdate={update} onDelete={vi.fn()} onClose={close} />)
  const rail = screen.getByTestId('right-inspector')
  fireEvent.change(within(rail).getByTestId('task-title-input'), { target: { value: 'Edited' } })
  fireEvent.click(screen.getByTestId('inspector-tab-ai'))
  expect(screen.queryByTestId('task-detail-form')).toBeNull()
  fireEvent.click(screen.getByTestId('inspector-tab-details'))
  fireEvent.click(screen.getByTestId('right-drawer-collapse-btn'))
  fireEvent.keyDown(window, { key: '.', metaKey: true })
  expect(screen.getByTestId('task-title-input')).toHaveValue('Edited')
  // Leaving the field writes it down. What could not be written down stays, with a way to try again.
  fireEvent.blur(screen.getByTestId('task-title-input'))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.getByTestId('task-title-input')).toHaveValue('Edited')
  expect(close).not.toHaveBeenCalled()
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), { title: 'Edited' })
  fireEvent.click(await screen.findByText(/reviewer/))
  expect(useUIStore.getState()).toMatchObject({ activeSessionId: 's1', inspectorTab: 'ai' })
})

it('keeps locked Agent in front and attaches only on explicit action without sending or replacing text', () => {
  useUIStore.setState({ agentLocked: true, agentStreaming: true })
  fixture(<InspectorContent title="#tag" entity={{ kind: 'tag', id: 'tag', title: '#tag' }}><p>Details</p></InspectorContent>)
  fireEvent.click(screen.getByTestId('probe'))
  expect(screen.getByTestId('probe')).toHaveTextContent(/^draft\/$/)
  expect(screen.queryByText('Details')).toBeNull()
  expect(useUIStore.getState().agentStreaming).toBe(true)
  fireEvent.click(screen.getByTestId('inspector-reference'))
  expect(screen.getByTestId('probe')).toHaveTextContent('draft/tag')
  expect(screen.getByTestId('inspector-reference')).toBeDisabled()
  expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  fireEvent.click(screen.getByTestId('inspector-tab-details'))
  expect(screen.getByText('Details')).toBeVisible()
  expect(useUIStore.getState().agentLocked).toBe(false)
})

it('opens the Details tab for a registered selection unless the surface opts out with activate={false}', () => {
  useUIStore.setState({ inspectorTab: 'ai', rightDrawerMode: 'pinned', inspectorOpen: true })
  const first = fixture(<InspectorContent title="Page"><p>Page detail</p></InspectorContent>)
  expect(useUIStore.getState().inspectorTab).toBe('details')
  expect(screen.getByText('Page detail')).toBeVisible()
  first.unmount()

  // A surface docked beside the drawer (Quick Look) registers its inspector without taking the tab over.
  useUIStore.setState({ inspectorTab: 'ai', rightDrawerMode: 'pinned', inspectorOpen: true })
  fixture(<InspectorContent title="Quick Look" activate={false}><p>Docked detail</p></InspectorContent>)
  expect(useUIStore.getState().inspectorTab).toBe('ai')
  expect(screen.queryByText('Docked detail')).toBeNull()
  fireEvent.click(screen.getByTestId('inspector-tab-details'))
  expect(screen.getByText('Docked detail')).toBeVisible()
})

it('uses an overlay when two rails would squeeze the stage and restores the saved width on expansion', () => {
  vi.stubGlobal('innerWidth', 800)
  useUIStore.setState({ rightDrawerWidth: 490 })
  fixture(<InspectorContent title="Note"><p>Note</p></InspectorContent>)
  const panel = screen.getByTestId('right-inspector')
  expect(panel).toHaveAttribute('data-overlay', 'true')
  vi.stubGlobal('innerWidth', 1440)
  fireEvent.resize(window)
  expect(panel).not.toHaveAttribute('data-overlay')
  expect(panel).toHaveStyle({ width: '490px' })
})

it('supports mobile detail switching without a resize handle and dismisses the overlay on Escape', () => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media, matches: media.includes('767px'), addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
  fixture(<InspectorContent title="Mobile"><p>Mobile detail</p></InspectorContent>)
  expect(screen.getByRole('dialog')).toHaveFocus()
  expect(screen.queryByTestId('right-drawer-resizer')).toBeNull()
  fireEvent.click(screen.getByTestId('inspector-tab-ai'))
  fireEvent.click(screen.getByTestId('inspector-tab-details'))
  expect(screen.getByText('Mobile detail')).toBeVisible()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByTestId('right-inspector')).toBeNull()
})

it('re-stages a failed task for confirmation with its previous agent and leaves the edited form intact', async () => {
  const client = createStudioQueryClient()
  vi.mocked(fetch).mockImplementation(async input => String(input).endsWith('/tasks/t1')
    ? Response.json({ id: 't1', agent_runs: [
        { session_id: 's1', status: 'failed', agent_id: 'agt_0123', agent_name: 'Review bot',
          provider_id: 'p1', model: 'custom-1', created_at: '2026-01-01' },
      ] })
    : Response.json({ items: [{ id: 'p1', name: 'Studio provider' }] }))
  const stage = vi.fn()
  const update = vi.fn().mockResolvedValue(true)
  fixture(<TaskDetailModal open task={{
    id: 't1', title: 'Task', assignee_kind: 'user', priority: 'p1', status: 'todo',
    created_at: '', updated_at: '', sort_order: 0,
  }} agents={[]} topics={[]} readOnly={false} onCreate={vi.fn()} onUpdate={update} onDelete={vi.fn()} onClose={vi.fn()} onStageDispatch={stage} />, client)
  fireEvent.change(screen.getByTestId('task-title-input'), { target: { value: 'Unsaved' } })
  expect(await screen.findByText(/Review bot · Studio provider · custom-1/)).toBeInTheDocument()
  expect(screen.getByTestId('task-agent-history')).not.toHaveTextContent('agt_0123')
  fireEvent.click(await screen.findByText(/再来一次|Run again/))
  expect(client.getQueryData(['taskAgentTarget', 't1'])).toEqual({
    agent_id: 'agt_0123', provider_id: 'p1', model: 'custom-1',
  })
  expect(stage).toHaveBeenCalledWith(expect.objectContaining({ id: 't1', assignee_agent_id: 'agt_0123' }))
  expect(useUIStore.getState().inspectorTab).toBe('ai')
  // The Agent reads the task, so what was being written is written down first.
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), { title: 'Unsaved' })
  fireEvent.click(screen.getByTestId('inspector-tab-details'))
  expect(screen.getByTestId('task-title-input')).toHaveValue('Unsaved')
})
