import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '../../../app/AppShell'
import { useUIStore } from '../../../state/ui'
import { AgentThreadView } from '../AgentThreadView'
import { fakeDaemon, mount, resetAgent, Sheet, type Call } from './agentTestKit'

beforeEach(() => resetAgent())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const said: Record<string, string> = {
  grid: '# Grid notes\nKeep the 1px rules and the white space.',
  nodes: 'Every node answered.',
}

/** Two earlier conversations, and a daemon that can rename and delete them. */
function conversations(titles: Record<string, string> = { grid: 'Poster grid review', nodes: 'Remote node rounds' }) {
  const kept = new Map(Object.entries(titles))
  const row = (id: string) => ({ id, agent_id: 'weft-byok', agent_slug: 'weft-byok', title: kept.get(id), status: 'completed', updated_at: new Date().toISOString() })
  return ({ method, path, body }: Call) => {
    if (path.startsWith('/api/v1/agent/sessions?')) return { items: [...kept.keys()].map(row) }
    const id = /^\/api\/v1\/agent\/sessions\/(\w+)$/.exec(path)?.[1]
    if (!id) return undefined
    if (method === 'PATCH') { kept.set(id, String(body?.title)); return row(id) }
    if (method === 'DELETE') { kept.delete(id); return new Response(null, { status: 204 }) }
    return { ...row(id), messages: [{ id: `msg-${id}`, session_id: id, role: 'assistant', content_markdown: said[id] ?? id }] }
  }
}

const switcher = () => screen.getByTestId('agent-session-switcher')
const openList = async () => {
  fireEvent.click(switcher())
  return screen.findByRole('dialog', { name: 'Earlier conversations' })
}
const pick = async (list: HTMLElement, id: string) => fireEvent.click(await within(list).findByTestId(`agent-session-item-${id}`))

describe('earlier conversations', () => {
  it('can be opened, and left again for a new one', async () => {
    fakeDaemon(conversations())
    mount(<AgentThreadView />)
    expect(switcher()).toHaveTextContent('New conversation')
    expect(screen.getByTestId('agent-session-new')).toBeDisabled()

    await pick(await openList(), 'grid')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('Keep the 1px rules and the white space.')).toBeVisible()
    await waitFor(() => expect(switcher()).toHaveTextContent('Poster grid review'))

    const list = await openList()
    expect(within(list).getByTestId('agent-session-item-grid')).toHaveAttribute('aria-current', 'true')
    await pick(list, 'nodes')
    expect(await screen.findByText('Every node answered.')).toBeVisible()
    expect(screen.queryByText('Keep the 1px rules and the white space.')).toBeNull()

    fireEvent.click(screen.getByTestId('agent-session-new'))
    expect(switcher()).toHaveTextContent('New conversation')
    expect(screen.queryByText('Every node answered.')).toBeNull()
    expect(screen.getByTestId('drawer-thread-input')).toHaveFocus()
  })

  it('are offered when the empty box is taken up, the open one first', async () => {
    fakeDaemon(conversations({ nodes: 'Remote node rounds', grid: 'Poster grid review', third: 'Third', fourth: 'Fourth' }))
    useUIStore.setState({ activeSessionId: 'grid' })
    mount(<Sheet />)
    const input = screen.getByTestId('floating-agent-input')
    fireEvent.focus(input)
    const first = await screen.findByRole('button', { name: /^Poster grid review/ })
    expect(first).toHaveTextContent('Open')
    const rows = screen.getAllByRole('button', { name: /^(Poster grid review|Remote node rounds|Third|Fourth)/ })
    expect(rows.map((row) => row.textContent)).toEqual(['Poster grid reviewOpen', 'Remote node rounds', 'Third'])

    fireEvent.click(screen.getByRole('button', { name: /^Remote node rounds/ }))
    expect(await screen.findByText('Every node answered.')).toBeVisible()
    expect(useUIStore.getState().activeSessionId).toBe('nodes')
  })

  it('can be given another name, and Escape keeps the old one', async () => {
    const daemon = fakeDaemon(conversations())
    mount(<AgentThreadView />)
    const list = await openList()
    fireEvent.click(await within(list).findByRole('button', { name: 'Rename: Poster grid review' }))
    const field = () => within(list).getByRole('textbox', { name: 'Name of the conversation' })
    expect(field()).toHaveValue('Poster grid review')
    fireEvent.change(field(), { target: { value: 'Something else' } })
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(within(list).queryByRole('textbox')).toBeNull()
    // The Escape ended the renaming and nothing more.
    expect(screen.getByRole('dialog', { name: 'Earlier conversations' })).toBeInTheDocument()
    expect(daemon.sent('/sessions/grid', 'PATCH')).toEqual([])

    fireEvent.click(within(list).getByRole('button', { name: 'Rename: Poster grid review' }))
    fireEvent.change(field(), { target: { value: '   ' } })
    expect(within(list).getByRole('button', { name: 'Save name' })).toBeDisabled()
    fireEvent.change(field(), { target: { value: '  Swiss posters ' } })
    fireEvent.click(within(list).getByRole('button', { name: 'Save name' }))
    await waitFor(() => expect(daemon.sent('/sessions/grid', 'PATCH').map((call) => call.body)).toEqual([{ title: 'Swiss posters' }]))
    expect(await within(list).findByRole('button', { name: 'Rename: Swiss posters' })).toBeInTheDocument()
  })

  it('are deleted only after a question, and the open one gives way to a new one', async () => {
    const daemon = fakeDaemon(conversations())
    useUIStore.setState({ activeSessionId: 'grid' })
    mount(<AgentThreadView />)
    await screen.findByText('Keep the 1px rules and the white space.')
    const list = await openList()
    const bin = () => within(list).findByRole('button', { name: 'Delete: Poster grid review' })

    fireEvent.click(await bin())
    const question = within(list).getByRole('alertdialog', { name: 'Delete “Poster grid review”?' })
    expect(question).toHaveTextContent('It cannot be brought back.')
    fireEvent.click(within(question).getByRole('button', { name: 'Keep' }))
    expect(daemon.sent('/sessions/grid', 'DELETE')).toEqual([])
    expect(useUIStore.getState().activeSessionId).toBe('grid')

    fireEvent.click(await bin())
    fireEvent.click(within(list).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(daemon.sent('/sessions/grid', 'DELETE')).toHaveLength(1))
    await waitFor(() => expect(useUIStore.getState().activeSessionId).toBeNull())
    // The question goes with the row it asked about.
    await waitFor(() => expect(within(list).queryByRole('alertdialog')).toBeNull())
    expect(within(list).queryByTestId('agent-session-item-grid')).toBeNull()
    expect(within(list).getByTestId('agent-session-item-nodes')).toBeInTheDocument()
    expect(switcher()).toHaveTextContent('New conversation')
  })

  it('can be found by name once there are many, and the ones taken off long ago stay off', async () => {
    localStorage.setItem('weft-hidden-agent-sessions', JSON.stringify(['gone']))
    fakeDaemon(conversations({ a: 'Alpha notes', b: 'Beta notes', c: 'Gamma', d: 'Delta', e: 'Epsilon', f: 'Zeta', g: 'Eta', gone: 'Thrown away' }))
    mount(<AgentThreadView />)
    const list = await openList()
    await within(list).findByTestId('agent-session-item-a')
    expect(within(list).queryByText('Thrown away')).toBeNull()
    const find = within(list).getByRole('searchbox', { name: 'Find a conversation' })
    fireEvent.change(find, { target: { value: 'notes' } })
    expect(within(list).getAllByTestId(/^agent-session-item-/).map((row) => row.dataset.testid)).toEqual(['agent-session-item-a', 'agent-session-item-b'])
    fireEvent.change(find, { target: { value: 'nothing of the sort' } })
    expect(list).toHaveTextContent('None by that name')
  })

  it('offer no renaming or deleting while read-only', async () => {
    useUIStore.setState({ daemonReadonly: true })
    fakeDaemon(conversations())
    mount(<AgentThreadView />)
    const list = await openList()
    await within(list).findByTestId('agent-session-item-grid')
    expect(within(list).queryByRole('button', { name: /^(Rename|Delete):/ })).toBeNull()
  })

  it('keep the Agent they were started with, while new ones follow the preference', async () => {
    const agents = [{ id: 'primary', slug: 'primary', name: 'Default', kind: 'byok', enabled: true }, { id: 'editor', slug: 'editor', name: 'Copy desk', kind: 'headless_cli', command: 'edit', enabled: true }]
    useUIStore.setState({ activeSessionId: 'old', activeAgentId: 'primary' })
    fakeDaemon(({ path }) => {
      if (path === '/api/v1/acp/agents') return { items: agents }
      if (path === '/api/v1/agent/sessions/old') return { id: 'old', agent_id: 'editor', agent_slug: 'editor', status: 'failed', messages: [
        { id: 'late', role: 'assistant', status: 'failed', content_markdown: 'Agent execution failed: context deadline exceeded' },
        { id: 'partial', role: 'assistant', status: 'cancelled', content_markdown: 'Half of the answer' },
      ] }
    })
    mount(<AgentThreadView />)
    await waitFor(() => expect(screen.getByTestId('agent-figure')).toHaveAccessibleName(/^Copy desk/))
    // A failed turn says why in plain words; what was written before a stop is kept.
    expect(await screen.findByTestId('agent-turn-receipt')).toHaveTextContent('Response timed out')
    expect(screen.queryByTestId('thread-save-canvas-late')).toBeNull()
    expect(screen.getByText('Half of the answer')).toBeVisible()

    fireEvent.click(screen.getByTestId('agent-session-new'))
    await waitFor(() => expect(screen.getByTestId('agent-figure')).toHaveAccessibleName(/^Default/))
    expect(useUIStore.getState().activeAgentId).toBe('primary')
  })
})

describe('keeping an answer on the canvas', () => {
  it('puts it on the board as a note, and ⌘Z takes it off again', async () => {
    useUIStore.setState({ activeSessionId: 'grid', agentPanel: 'thread' })
    let made = 0
    const daemon = fakeDaemon((call) => {
      if (call.path.endsWith('/auth/status')) return { auth_required: false, authenticated: true, readonly_mode: false }
      if (call.path === '/api/v1/canvas/boards/default') return { board: { id: 'default' }, nodes: [], edges: [] }
      if (call.method === 'POST' && call.path === '/api/v1/canvas/nodes') return { ...call.body, id: `note-${++made}` }
      if (call.method === 'DELETE') return { deleted: call.path }
      return conversations()(call)
    })
    mount(<Routes><Route element={<AppShell />}><Route path="/library" element={<p>Gallery</p>} /></Route></Routes>)

    fireEvent.click(await screen.findByTestId('thread-save-canvas-msg-grid'))
    await waitFor(() => expect(daemon.sent('/canvas/nodes')).toHaveLength(1))
    expect(daemon.sent('/canvas/nodes')[0].body).toMatchObject({ kind: 'note', board_id: 'default', title: 'Grid notes', body_md: said.grid })
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)?.title).toBe('Saved note card to Spatial Canvas'))

    fireEvent.keyDown(document.body, { key: 'z', metaKey: true })
    await waitFor(() => expect(daemon.sent('/canvas/nodes/note-1', 'DELETE')).toHaveLength(1))
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true, shiftKey: true })
    await waitFor(() => expect(daemon.sent('/canvas/nodes')).toHaveLength(2))
  })
})
