import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '../../../app/AppShell'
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
    await later(1400)
    expect(screen.getByTestId('asset-tile-a1')).not.toHaveClass('weft-jump-flash')
  })
})
