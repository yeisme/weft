import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { ASSET_ID_MIME } from '../../vault/dragPayload'
import { AgentThreadView } from '../AgentThreadView'
import { buildDecisionAgentInstruction } from '../decisionModels'
import { fakeDaemon, mount, resetAgent, Sheet, type Call } from './agentTestKit'
import { AgentLayer } from './AgentLayer'

beforeEach(() => resetAgent())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const surfaces = [
  ['the box over the page', Sheet, 'floating-agent-input'],
  ['the docked conversation', () => <AgentThreadView />, 'drawer-thread-input'],
] as const

/** A daemon that keeps what was asked and reads it back as the saved conversation. */
function remembering() {
  const asked: string[] = []
  return ({ method, path, body }: Call) => {
    if (method === 'POST' && path === '/api/v1/agent/sessions') return { id: 's', status: 'idle' }
    if (path.endsWith(':prompt')) { asked.push(String(body?.prompt)); return { session: { id: 's', status: 'completed' }, status: 'completed' } }
    if (path === '/api/v1/agent/sessions/s') return { id: 's', status: 'completed', messages: asked.map((words, i) => ({ id: `m${i}`, role: 'user', content_markdown: words })) }
  }
}

const shape = (id: 'svg' | 'card' | 'math') => {
  fireEvent.click(screen.getByRole('button', { name: 'Add something' }))
  fireEvent.click(screen.getByRole('button', { name: /^Shape of the answer/ }))
  fireEvent.click(screen.getByTestId(`agent-format-${id}`))
}
const pieces = () => screen.getByTestId('agent-pieces')

describe('the keyboard', () => {
  it.each(surfaces)('stays in the box when the first message begins a conversation, and Escape still works (%s)', async (_name, Surface, inputId) => {
    const daemon = fakeDaemon(remembering())
    useUIStore.setState({ agentPanel: 'thread' })
    mount(<Surface />)
    const box = screen.getByTestId(inputId)
    box.focus()
    fireEvent.change(box, { target: { value: 'First' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(useUIStore.getState().activeSessionId).toBe('s'))
    await waitFor(() => expect(screen.getByTestId(inputId)).toHaveValue(''))
    expect(screen.getByTestId(inputId)).toBe(box)
    expect(box).toHaveFocus()

    fireEvent.change(box, { target: { value: 'Second' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(2))
    expect(box).toHaveFocus()
  })

  it('is in the instruction of a task that waits, also when the layer only appears now', async () => {
    fakeDaemon()
    useUIStore.setState({ stagedDispatch: { taskId: 't1', taskTitle: 'Poster', priority: 'high', prompt: 'Draft three posters', attachedAssets: [] } })
    mount(<Sheet />)
    const words = await screen.findByTestId('dispatch-prompt')
    await act(async () => { await new Promise((done) => setTimeout(done, 30)) })
    expect(words).toHaveFocus()
  })

  it('goes back to where it was on the page, by Escape and by the shortcut', async () => {
    fakeDaemon()
    mount(<><button type="button">A tile</button><Sheet /></>)
    const tile = screen.getByRole('button', { name: 'A tile' })
    const box = () => screen.getByTestId('floating-agent-input')
    act(() => { tile.focus(); useUIStore.getState().toggleFloatingComposer() })
    await waitFor(() => expect(box()).toHaveFocus())
    fireEvent.keyDown(box(), { key: 'Escape', isComposing: true })
    expect(box()).toHaveFocus()
    fireEvent.keyDown(box(), { key: 'Escape', keyCode: 229 })
    expect(box()).toHaveFocus()
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(tile).toHaveFocus()

    act(() => useUIStore.getState().toggleFloatingComposer())
    await waitFor(() => expect(box()).toHaveFocus())
    act(() => useUIStore.getState().toggleFloatingComposer())
    await waitFor(() => expect(tile).toHaveFocus())
  })

  it('starts over in a fresh box when another conversation is opened', async () => {
    fakeDaemon(remembering())
    mount(<Sheet />)
    const box = screen.getByTestId('floating-agent-input')
    act(() => useUIStore.getState().setActiveSessionId('s'))
    await waitFor(() => expect(screen.getByTestId('floating-agent-input')).not.toBe(box))
  })
})

describe('the shape of the answer', () => {
  it.each(surfaces)('is chosen beside the words, goes along as instructions and never into them (%s)', async (_name, Surface, inputId) => {
    const daemon = fakeDaemon(remembering())
    useUIStore.setState({ agentPanel: 'thread' })
    mount(<Surface />)
    const input = () => screen.getByTestId(inputId)

    shape('card')
    expect(pieces()).toHaveTextContent('Metrics card')
    expect(input()).toHaveValue('')
    expect(input()).toHaveFocus()
    shape('svg')
    expect(pieces()).toHaveTextContent('SVG diagram')
    expect(pieces()).not.toHaveTextContent('Metrics card')
    fireEvent.click(screen.getByRole('button', { name: 'Remove: SVG diagram' }))
    expect(screen.queryByTestId('agent-pieces')).toBeNull()
    shape('math')
    shape('math')
    // Pressing the chosen one again takes it back.
    expect(screen.queryByTestId('agent-pieces')).toBeNull()

    shape('math')
    fireEvent.change(input(), { target: { value: 'Derive Bayes rule' } })
    expect(input()).toHaveValue('Derive Bayes rule')
    fireEvent.keyDown(input(), { key: 'Enter' })
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    const prompt = String(daemon.sent(':prompt')[0].body?.prompt)
    expect(prompt).toMatch(/^Derive Bayes rule\n\n/)
    expect(prompt).toContain('$$…$$')

    // The conversation shows the words and a quiet note of the shape, not the instructions.
    const message = await screen.findByTestId('agent-user-message')
    expect(within(message).getByTestId('user-msg-format-math')).toHaveTextContent('LaTeX math')
    expect(message).toHaveTextContent('Derive Bayes rule')
    expect(message).not.toHaveTextContent('$$')
  })

  it.each([
    ['diagram', 'SVG diagram'],
    ['chart', 'Metrics card'],
    ['math', 'LaTeX math'],
  ])('can be asked for with /%s, alone or after the words', async (command, label) => {
    fakeDaemon()
    mount(<Sheet />)
    const input = () => screen.getByTestId('floating-agent-input')
    fireEvent.change(input(), { target: { value: `/${command}` } })
    fireEvent.click(await screen.findByTestId(`agent-slash-option-${command}`))
    expect(pieces()).toHaveTextContent(label)
    expect(input()).toHaveValue('')

    fireEvent.click(screen.getByRole('button', { name: `Remove: ${label}` }))
    fireEvent.change(input(), { target: { value: `the Q3 plan /${command}` } })
    fireEvent.click(await screen.findByTestId(`agent-slash-option-${command}`))
    expect(pieces()).toHaveTextContent(label)
    expect(input()).toHaveValue('the Q3 plan ')
  })
})

describe('a way of judging', () => {
  it('chosen beside the words, goes along as instructions until it is taken off', async () => {
    const daemon = fakeDaemon(remembering())
    mount(<AgentThreadView />)
    const input = () => screen.getByTestId('drawer-thread-input')
    fireEvent.click(screen.getByRole('button', { name: 'Add something' }))
    fireEvent.click(screen.getByRole('button', { name: /^Decision lens/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'ICE priority' }))
    expect(pieces()).toHaveTextContent('ICE priority')
    expect(input()).toHaveValue('')

    fireEvent.change(input(), { target: { value: 'Rank the ideas' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    expect(daemon.sent(':prompt')[0].body?.prompt).toBe(`Rank the ideas\n\n${buildDecisionAgentInstruction('ice', 'en')}`)
    // What was said reads back as it was written.
    expect((await screen.findByTestId('agent-user-message')).textContent).toBe('Rank the ideas')

    fireEvent.click(screen.getByRole('button', { name: 'Remove: ICE priority' }))
    fireEvent.change(input(), { target: { value: 'And the rest' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(2))
    expect(daemon.sent(':prompt')[1].body?.prompt).toBe('And the rest')
  })
})

describe('a read-only daemon', () => {
  it.each(surfaces)('says so and sends nothing, not even words written before (%s)', async (_name, Surface, inputId) => {
    const daemon = fakeDaemon(remembering())
    mount(<Surface />)
    const input = () => screen.getByTestId(inputId)
    fireEvent.change(input(), { target: { value: 'Half a thought' } })
    act(() => useUIStore.setState({ daemonReadonly: true }))

    expect(input()).toHaveAttribute('placeholder', 'Weft is read-only right now')
    expect(input()).toBeDisabled()
    expect(screen.getByTestId('agent-send')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add something' })).toBeDisabled()
    fireEvent.keyDown(input(), { key: 'Enter' })
    fireEvent.click(screen.getByTestId('agent-send'))

    const box = screen.getByTestId('agent-box')
    fireEvent.drop(box, { dataTransfer: { types: [ASSET_ID_MIME], files: [], getData: () => 'a1' } })
    fireEvent.paste(box, { clipboardData: { files: [], getData: () => 'https://example.com/page' } })
    await act(() => new Promise((done) => setTimeout(done, 20)))
    expect(screen.queryByTestId('agent-pieces')).toBeNull()
    expect(daemon.calls.filter((call) => call.method !== 'GET')).toEqual([])
    expect(input()).toHaveValue('Half a thought')
  })

  it('offers no way to begin, in Chinese too', () => {
    setStudioLocale('zh-CN')
    useUIStore.setState({ daemonReadonly: true })
    fakeDaemon()
    mount(<AgentThreadView />)
    expect(screen.getByTestId('drawer-thread-input')).toHaveAttribute('placeholder', 'Weft 现在只读，解锁后可以发')
    for (const starter of within(screen.getByTestId('agent-starter-prompts')).getAllByRole('button')) expect(starter).toBeDisabled()
  })
})

describe('the box itself', () => {
  it('takes the caret when pressed anywhere that is not a control', () => {
    fakeDaemon()
    mount(<Sheet />)
    const input = screen.getByTestId('floating-agent-input')
    expect(input).not.toHaveFocus()
    fireEvent.mouseDown(screen.getByTestId('agent-box'))
    expect(input).toHaveFocus()
  })

  it('sits centred over the page, and keeps clear of a drawer that lies over it', () => {
    fakeDaemon()
    const stage = document.createElement('div')
    stage.getBoundingClientRect = () => new DOMRect(216, 0, 1064, 800)
    const drawer = document.createElement('aside')
    drawer.dataset.testid = 'right-inspector'
    drawer.dataset.overlay = 'true'
    drawer.getBoundingClientRect = () => new DOMRect(700, 0, 580, 800)
    mount(<AgentLayer stageRef={{ current: stage }} />)
    const place = () => { const { left, width } = screen.getByTestId('agent-layer').style; return { left, width } }
    expect(place()).toEqual({ left: '748px', width: '640px' })

    document.body.append(drawer)
    act(() => useUIStore.getState().setRightDrawerWidth(580))
    expect(place()).toEqual({ left: '458px', width: '452px' })
    drawer.remove()
  })

  it('starts a comparison from the asset on screen', async () => {
    fakeDaemon(({ path }) => (path === '/api/v1/vault/assets/a1' ? { id: 'a1', title: 'Poster', sensitivity: 'normal' } : undefined))
    useUIStore.setState({ selectedAssetId: 'a1' })
    mount(<Sheet />)
    await waitFor(() => expect(screen.getByTestId('agent-scope')).toHaveTextContent('Poster'))
    act(() => screen.getByTestId('floating-agent-input').focus())
    fireEvent.click(screen.getByRole('button', { name: 'Compare assets' }))
    expect(useUIStore.getState().comparisonChoices).toEqual([{ id: 'a1', title: 'Poster' }])
  })
})

describe('who may do what', () => {
  it('offers a permission only for an Agent that was set up, not for the built-in one', async () => {
    const writer = { id: 'writer', slug: 'writer', name: 'Writer', kind: 'headless_cli', command: 'writer', sandbox_mode: 'read_only', permission_support: 'enforced', enabled: true }
    const builtIn = { id: 'weft-byok', slug: 'weft-byok', name: 'Weft', kind: 'byok', sandbox_mode: 'read_only', enabled: true, builtin: true }
    fakeDaemon(({ path }) => (path === '/api/v1/acp/agents' ? { items: [builtIn, writer] } : undefined))
    mount(<Sheet />)
    await waitFor(() => expect(screen.getByTestId('agent-figure')).toHaveAccessibleName('Weft'))
    expect(screen.queryByTestId('agent-trust-mode-toggle')).toBeNull()
    act(() => useUIStore.getState().setActiveAgentId('writer'))
    expect(screen.getByTestId('agent-trust-mode-toggle')).toHaveAccessibleName('Permission: Look only')
  })
})
