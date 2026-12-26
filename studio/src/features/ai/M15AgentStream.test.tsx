import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useInRouterContext } from 'react-router-dom'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
import { AgentLayer } from './layer/AgentLayer'

vi.mock('./layer/useStartResearch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./layer/useStartResearch')>()
  return { ...actual, useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } }, isError: false, isLoading: false }) }
})

function FloatingAgentBar() {
  const inRouter = useInRouterContext()
  const layer = <AgentLayer stageRef={{ current: null }} />
  return inRouter ? layer : <MemoryRouter>{layer}</MemoryRouter>
}

function mount(component: ReactNode, qc = createStudioQueryClient()) {
  return render(<QueryClientProvider client={qc}><MemoryRouter>{component}</MemoryRouter></QueryClientProvider>)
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

describe('AgentComposer dispatch behavior', () => {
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
    expect(await screen.findByTestId('agent-agents-query-error')).toBeVisible()
    act(() => useUIStore.getState().stageTaskDispatch(draft))

    expect(await screen.findByTestId('dispatch-agent-query-error')).toBeVisible()
    expect(screen.getByRole('button', { name: agentCopy('en', 'confirm') })).toBeDisabled()
    fireEvent.click(screen.getByTestId('dispatch-prompt'))
    fireEvent.keyDown(screen.getByTestId('dispatch-prompt'), { key: 'Enter' })
    expect(post).not.toHaveBeenCalled()
    expect(useUIStore.getState().stagedDispatch).toEqual(draft)
  })
})

describe('AgentThreadLog and AgentActivity behavior', () => {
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
