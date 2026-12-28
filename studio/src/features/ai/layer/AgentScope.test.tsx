import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '../../../app/AppShell'
import { useAudioPlayerStore } from '../../../state/audioPlayerStore'
import { createStudioQueryClient, queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { ASSET_ID_MIME } from '../../vault/dragPayload'
import { AGENT_MENTION_QUERY_KEY } from '../agentMentionData'
import { AgentThreadView } from '../AgentThreadView'
import { fakeDaemon, mount, resetAgent, Sheet, type Call } from './agentTestKit'

beforeEach(() => resetAgent())
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

const asset = (id: string, title: string, sensitivity = 'normal') => ({ id, title, sensitivity, summary: `${title} on a 12 column grid`, tags: [], revision: 1 })
const poster = asset('a1', 'Poster')

const library = ({ method, path }: Call) => {
  if (path === '/api/v1/vault/assets/a1') return poster
  if (method === 'POST' && path === '/api/v1/agent/sessions') return { id: 's', status: 'idle' }
  if (path.endsWith(':prompt')) return { session: { id: 's', status: 'completed' }, status: 'completed' }
  if (path === '/api/v1/agent/sessions/s') return { id: 's', status: 'completed', messages: [] }
}

/** The library with the poster open, and whatever else the client already knows. */
function onTheLibrary() {
  useUIStore.setState({ selectedAssetId: 'a1' })
  const qc = createStudioQueryClient()
  qc.setQueryData(queryKeys.vaultAsset('a1'), poster)
  qc.setQueryData(AGENT_MENTION_QUERY_KEY, [{ kind: 'asset', id: 'a1', title: 'Poster' }])
  return qc
}

const box = () => screen.getByTestId('agent-box')
const chip = () => screen.getByTestId('agent-scope')
const say = (input: HTMLElement, words: string) => {
  fireEvent.change(input, { target: { value: words } })
  fireEvent.keyDown(input, { key: 'Enter' })
}
const dragged = (id: string) => ({ types: [ASSET_ID_MIME], files: [], getData: (type: string) => (type === ASSET_ID_MIME ? id : '') })

const surfaces = [
  ['the box over the page', Sheet, 'floating-agent-input'],
  ['the docked conversation', () => <AgentThreadView />, 'drawer-thread-input'],
] as const

describe('what goes along with a message', () => {
  it('names the asset on screen and sends it with the words', async () => {
    const daemon = fakeDaemon(library)
    mount(<Sheet />, { qc: onTheLibrary() })
    expect(chip()).toHaveTextContent('Poster')
    expect(chip()).toHaveAttribute('aria-pressed', 'true')
    expect(chip()).toHaveAccessibleName('It sees “Poster”. Click to hide it')
    say(screen.getByTestId('floating-agent-input'), 'Describe it')
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    expect(daemon.sent(':prompt')[0].body).toMatchObject({ prompt: 'Describe it', asset_ids: ['a1'], workspace_context: { selected_asset_ids: ['a1'] } })
  })

  it('leaves out an asset that was taken off, for this message and the next', async () => {
    const daemon = fakeDaemon(library)
    mount(<Sheet />, { qc: onTheLibrary() })
    fireEvent.click(chip())
    expect(chip()).toHaveAttribute('aria-pressed', 'false')
    expect(chip()).toHaveAccessibleName('It does not see “Poster”. Click to show it')

    const input = screen.getByTestId('floating-agent-input')
    say(input, 'First')
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    await waitFor(() => expect(screen.getByTestId('floating-agent-input')).toHaveValue(''))
    say(screen.getByTestId('floating-agent-input'), 'Second')
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(2))
    for (const call of daemon.sent(':prompt')) {
      expect(call.body?.asset_ids).toEqual([])
      expect(call.body).not.toHaveProperty('workspace_context.selected_asset_ids')
    }
    expect(chip()).toHaveAttribute('aria-pressed', 'false')
  })

  it('shows one conversation at a time, and keeps what was taken off when it moves into the drawer', async () => {
    fakeDaemon((call) => (call.path.endsWith('/auth/status') ? { auth_required: false, authenticated: true, readonly_mode: false } : library(call)))
    useUIStore.setState({ agentPanel: 'thread' })
    mount(<Routes><Route element={<AppShell />}><Route path="/library" element={<p>Gallery</p>} /></Route></Routes>, { qc: onTheLibrary() })

    await screen.findByTestId('floating-agent-input')
    expect(screen.queryByTestId('drawer-thread-input')).toBeNull()
    fireEvent.click(chip())

    fireEvent.click(screen.getByRole('button', { name: 'Dock to the right' }))
    await screen.findByTestId('drawer-thread-input')
    await waitFor(() => expect(screen.queryByTestId('floating-agent-input')).toBeNull())
    expect(screen.queryByTestId('agent-layer')).toBeNull()
    expect(chip()).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(screen.getByRole('button', { name: 'Float over the page' }))
    await screen.findByTestId('floating-agent-input')
    await waitFor(() => expect(screen.queryByTestId('drawer-thread-input')).toBeNull())
    expect(screen.getAllByTestId('agent-box')).toHaveLength(1)
    expect(chip()).toHaveAttribute('aria-pressed', 'false')
  })

  it('gives the box back over the page when the drawer turns to Details', async () => {
    fakeDaemon((call) => (call.path.endsWith('/auth/status') ? { auth_required: false, authenticated: true, readonly_mode: false } : library(call)))
    useUIStore.setState({ agentPanel: 'thread' })
    mount(<Routes><Route element={<AppShell />}><Route path="/library" element={<p>Gallery</p>} /></Route></Routes>, { qc: onTheLibrary() })
    fireEvent.click(await screen.findByRole('button', { name: 'Dock to the right' }))
    await screen.findByTestId('drawer-thread-input')
    await waitFor(() => expect(screen.queryByTestId('floating-agent-input')).toBeNull())

    fireEvent.click(within(screen.getByTestId('right-drawer-header')).getByRole('button', { name: 'Details' }))
    expect(await screen.findByTestId('floating-agent-input')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('drawer-thread-input')).toBeNull())
  })

  it('keeps a task that waits for confirmation, as edited, when the conversation is docked', async () => {
    const daemon = fakeDaemon((call) => {
      if (call.path.endsWith('/auth/status')) return { auth_required: false, authenticated: true, readonly_mode: false }
      if (call.path.endsWith(':run-agent')) return { task: { id: 'task' }, session: { id: 'thread', status: 'running' }, async: true }
      return library(call)
    })
    mount(<Routes><Route element={<AppShell />}><Route path="/library" element={<p>Gallery</p>} /></Route></Routes>)
    await screen.findByTestId('floating-agent-input')
    act(() => useUIStore.getState().stageTaskDispatch({ taskId: 'task', taskTitle: 'Check the list', priority: 'p1', prompt: 'Check the list', attachedAssets: [] }))
    fireEvent.change(screen.getByTestId('dispatch-prompt'), { target: { value: 'Check the first item only' } })

    act(() => useUIStore.getState().dockAgent(true))
    await screen.findByTestId('agent-thread-view')
    await waitFor(() => expect(screen.queryByTestId('agent-layer')).toBeNull())
    expect(screen.getAllByTestId('dispatch-confirm-bar')).toHaveLength(1)
    expect(screen.getByTestId('dispatch-prompt')).toHaveValue('Check the first item only')
    expect(daemon.sent(':run-agent')).toEqual([])

    fireEvent.keyDown(screen.getByTestId('dispatch-prompt'), { key: 'Enter' })
    await waitFor(() => expect(useUIStore.getState().activeSessionId).toBe('thread'))
    expect(daemon.sent(':run-agent').map((call) => call.body?.prompt_override)).toEqual(['Check the first item only'])
  })

  it('shows an asset again that was taken off, once it is asked about', () => {
    fakeDaemon(library)
    mount(<Sheet />, { qc: onTheLibrary() })
    fireEvent.click(chip())
    expect(chip()).toHaveAttribute('aria-pressed', 'false')
    // What "Ask the Agent" in the menu of the asset does.
    act(() => useUIStore.getState().sendAssetToAgent('a1'))
    expect(chip()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('floating-agent-input')).toHaveFocus()
  })

  it('does not take the asset on screen while the Agent is locked', async () => {
    useUIStore.setState({ agentLocked: true })
    const daemon = fakeDaemon(library)
    mount(<Sheet />, { qc: onTheLibrary() })
    expect(screen.queryByTestId('agent-scope')).toBeNull()
    say(screen.getByTestId('floating-agent-input'), 'Describe it')
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    expect(daemon.sent(':prompt')[0].body?.asset_ids).toEqual([])
  })

  it('takes the ticked assets along, counts them and leaves restricted ones at home', async () => {
    const daemon = fakeDaemon(library)
    const qc = createStudioQueryClient()
    qc.setQueryData([...queryKeys.vaultAssetsAll, 'wall'], { items: [asset('a1', 'Poster'), asset('a2', 'Flyer', 'personal'), asset('a3', 'Contract', 'restricted')] })
    useUIStore.setState({ selectedAssetIds: ['a1', 'a2', 'a3'], selectedAssetId: 'a1' })
    mount(<Sheet />, { qc })
    expect(chip()).toHaveTextContent('2 files')
    say(screen.getByTestId('floating-agent-input'), 'Compare them')
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    expect(daemon.sent(':prompt')[0].body?.asset_ids).toEqual(['a1', 'a2'])
  })

  it.each([
    ['the open document', '/build/prj_1', { activeBuildDocument: { projectId: 'prj_1', title: 'Launch brief', frontmatterEntries: [], linkedAssetsCount: 0 } },
      'Launch brief', { project_id: 'prj_1', workspace_context: { project_id: 'prj_1', route: '/build/prj_1' } }],
    ['the prototype screen', '/prototypes/prt_1', { activePrototypeContext: { prototypeId: 'prt_1', prototypeTitle: 'Shop', screenId: 'home', screenTitle: 'Home', screenSlug: 'home', device: 'desktop' } },
      'Shop · Home', { workspace_context: { prototype_id: 'prt_1', screen_id: 'home' } }],
  ] as const)('names %s, sends it along, and can be told not to', async (_name, route, state, label, goes) => {
    const daemon = fakeDaemon(library)
    useUIStore.setState(state)
    mount(<Sheet />, { route })
    const input = () => screen.getByTestId('floating-agent-input')
    expect(chip()).toHaveTextContent(label)
    say(input(), 'With it')
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    expect(daemon.sent(':prompt')[0].body).toMatchObject(goes)

    fireEvent.click(chip())
    await waitFor(() => expect(input()).toHaveValue(''))
    say(input(), 'Without it')
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(2))
    expect(daemon.sent(':prompt')[1].body).not.toHaveProperty('project_id')
    expect(daemon.sent(':prompt')[1].body).not.toHaveProperty('workspace_context')
  })

  it('names a canvas when there is nothing else to show', () => {
    fakeDaemon()
    useUIStore.setState({ activeCanvasBoardId: 'board' })
    mount(<Sheet />, { route: '/tasks' })
    expect(chip()).toHaveTextContent('This canvas')
    expect(chip()).toHaveAccessibleName('It sees “This canvas”. Click to hide it')
  })

  describe('while a track plays', () => {
    const playing = (sensitivity: string) => {
      useAudioPlayerStore.setState({ queue: [{ asset_id: 't1', title: 'Midnight Rain' } as never], currentIndex: 0 })
      const daemon = fakeDaemon((call) => (call.path === '/api/v1/vault/assets/t1' ? asset('t1', 'Midnight Rain', sensitivity) : library(call)))
      mount(<Sheet />, { route: '/music' })
      return daemon
    }
    afterEach(() => useAudioPlayerStore.setState({ queue: [], currentIndex: -1 }))

    it('names it when there is nothing else to show, and sends it along', async () => {
      const daemon = playing('normal')
      expect(await screen.findByTestId('agent-scope')).toHaveAccessibleName('It sees “Midnight Rain”. Click to hide it')
      say(screen.getByTestId('floating-agent-input'), 'What goes with this?')
      await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
      expect(daemon.sent(':prompt')[0].body).toMatchObject({ asset_ids: ['t1'], workspace_context: { selected_asset_ids: ['t1'] } })
    })

    it('says nothing of a track that is not to be shared', async () => {
      const daemon = playing('restricted')
      await waitFor(() => expect(daemon.calls.some((call) => call.path === '/api/v1/vault/assets/t1')).toBe(true))
      say(screen.getByTestId('floating-agent-input'), 'What goes with this?')
      await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
      expect(screen.queryByTestId('agent-scope')).toBeNull()
      expect(JSON.stringify(daemon.sent(':prompt')[0].body)).not.toContain('t1')
    })
  })

  it.each(surfaces)('takes an asset once however it is added, and undo brings a removed one back (%s)', async (_name, Surface, inputId) => {
    const daemon = fakeDaemon(library)
    mount(<Surface />, { qc: onTheLibrary() })
    const input = () => screen.getByTestId(inputId)
    const pills = () => screen.queryAllByTestId('entity-pill-asset-a1')

    fireEvent.drop(box(), { dataTransfer: dragged('a1') })
    await waitFor(() => expect(pills()).toHaveLength(1))
    // It now goes along by name, so the chip for what is on screen steps aside.
    expect(screen.queryByTestId('agent-scope')).toBeNull()
    fireEvent.drop(box(), { dataTransfer: dragged('a1') })
    await waitFor(() => expect(pills()).toHaveLength(1))

    fireEvent.click(screen.getByRole('button', { name: 'Remove Poster' }))
    expect(pills()).toHaveLength(0)
    fireEvent.keyDown(input(), { key: 'z', metaKey: true })
    expect(pills()).toHaveLength(1)

    fireEvent.change(input(), { target: { value: 'Look at @' } })
    fireEvent.click(await screen.findByTestId('agent-mention-option-asset-a1'))
    expect(input()).toHaveValue('Look at @Poster ')
    expect(pills()).toHaveLength(0)
    expect(screen.getAllByTestId('composer-inline-mention')).toHaveLength(1)

    fireEvent.keyDown(input(), { key: 'Enter' })
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    const sent = daemon.sent(':prompt')[0].body!
    expect(sent.asset_ids).toEqual(['a1'])
    expect(String(sent.prompt).match(/weft:\/\/asset\/a1/g)).toHaveLength(1)
  })

  it('previews an attached asset after a moment and goes to it on a press', async () => {
    fakeDaemon(library)
    const scrolled = vi.fn()
    const Where = () => <output data-testid="where">{useLocation().pathname}</output>
    useUIStore.setState({ selectedAssetId: null })
    const qc = createStudioQueryClient()
    qc.setQueryData(queryKeys.vaultAsset('a1'), poster)
    mount(<><div data-testid="asset-tile-a1" /><Sheet /><Where /></>, { qc })
    screen.getByTestId('asset-tile-a1').scrollIntoView = scrolled
    fireEvent.drop(box(), { dataTransfer: dragged('a1') })
    const pill = await screen.findByTestId('entity-pill-asset-a1')

    vi.useFakeTimers()
    const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    const name = within(pill).getByRole('button', { name: 'Poster' })
    fireEvent.mouseEnter(name)
    await later(150)
    expect(screen.queryByRole('tooltip')).toBeNull()
    await later(100)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Poster on a 12 column grid')
    fireEvent.mouseLeave(name)
    await later(0)
    expect(screen.queryByRole('tooltip')).toBeNull()

    fireEvent.click(name)
    await later(0)
    expect(useUIStore.getState().selectedAssetId).toBe('a1')
    expect(scrolled).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('asset-tile-a1')).toHaveClass('weft-jump-flash')
    expect(screen.getByTestId('where')).toHaveTextContent('/library')
    // Pressing it also selects it, and still it is there once.
    expect(screen.getAllByText('Poster')).toHaveLength(1)
    expect(screen.queryByTestId('agent-scope')).toBeNull()
    await later(1400)
    expect(screen.getByTestId('asset-tile-a1')).not.toHaveClass('weft-jump-flash')
  })
})
