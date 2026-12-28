import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { acpQueryKeys } from '../../api/endpoints/acp'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useAgentRunStore } from '../../state/agentRunStore'
import { parseAgentArgs } from './AgentManagerPanel'
import { AgentThreadView } from './AgentThreadView'
import { supportsModel } from './ModelPicker'

vi.mock('./layer/useStartResearch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./layer/useStartResearch')>()
  return { ...actual, useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 5, max_searches: 2, max_minutes: 5 } }, isError: false, isLoading: false }) }
})

const initial = useUIStore.getState()
const runs = useAgentRunStore.getState()
afterEach(() => {
  cleanup()
  useUIStore.setState(initial, true)
  useAgentRunStore.setState(runs, true)
  vi.unstubAllGlobals()
})

function mount(status = 'completed') {
  setStudioLocale('en')
  useUIStore.setState({ activeSessionId: 'old', activeAgentId: 'writer', stagedDispatch: null, daemonReadonly: false })
  const qc = createStudioQueryClient()
  const session = {
    id: 'old', agent_id: 'writer', agent_slug: 'writer', provider_id: 'first', model: 'original', status, messages: [],
    settings: { limits: { max_pages: 5, max_searches: 2, max_minutes: 5 } },
  }
  qc.setQueryData(acpQueryKeys.session('old'), session)
  qc.setQueryData(acpQueryKeys.agents, { items: [
    { id: 'writer', slug: 'writer', kind: 'byok', name: 'Writer', enabled: true },
    { id: 'cli', slug: 'cli', kind: 'headless_cli', command: '/bin/codex', name: 'CLI', enabled: true },
  ] })
  qc.setQueryData(queryKeys.providers, { items: [
    { id: 'first', name: 'A', is_default: true, kind: 'openai', default_model: 'original', has_api_key: true },
    { id: 'second', name: 'B', kind: 'openai', default_model: 'other', has_api_key: true },
  ] })
  const requests: { path: string; body: Record<string, unknown> }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const path = String(url)
    if (init?.method === 'POST') requests.push({ path, body: JSON.parse(init.body) })
    if (path.endsWith(':run-agent')) {
      if (requests.length === 1) return Response.json({ error: { message: 'Retry' } }, { status: 503 })
      return Response.json({ session: { ...session, id: 'task-run' } })
    }
    if (path.endsWith('/second/models')) return Response.json({ models: ['m-1', 'm-2'] })
    if (path.endsWith(':preview')) return Response.json({ confirmation_required: true, history_token: 'single-grant',
      history_count: 3, target: 'Writer · B (b.example) · m-2', previous_target: 'A', scopes: ['Project excerpt'] })
    if (path.endsWith('/agent/sessions')) return Response.json({ ...session, id: 'fresh' })
    if (path.endsWith(':prompt')) return Response.json({ status: 'completed' })
    if (path.endsWith('/old')) return Response.json(session)
    return Response.json({ items: [] })
  }))
  render(
    <MemoryRouter initialEntries={['/ai']}>
      <QueryClientProvider client={qc}><AgentThreadView selectedAssetId={null} /></QueryClientProvider>
    </MemoryRouter>,
  )
  return requests
}

it.each(['Cancel', 'Share and send', 'New thread without history'])('previews destination and scopes before %s', async (action) => {
  const requests = mount()
  const button = screen.getByTestId('agent-model-picker')
  expect(button).toHaveTextContent('original')
  fireEvent.click(button)
  // One popover, no dialog to confirm: picking a model applies immediately and closes the menu.
  const menu = await screen.findByTestId('model-menu')
  const group = within(menu).getByRole('group', { name: 'B' })
  fireEvent.click(await within(group).findByRole('option', { name: /m-2/ }))
  await waitFor(() => expect(screen.queryByTestId('model-menu')).toBeNull())
  await waitFor(() => expect(button).toHaveTextContent('m-2'))
  const input = screen.getByTestId('drawer-thread-input')
  fireEvent.change(input, { target: { value: 'continue' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  // The server's history-sharing check is shown inline, so the draft stays visible and nothing blocks.
  const strip = within(await screen.findByTestId('history-share-strip'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(strip.getByText('Writer · B (b.example) · m-2')).toBeVisible()
  expect(strip.getByText('Project excerpt')).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0].path).toMatch(/old:preview$/)
  expect(requests[0].body).toMatchObject({ agent_id: 'writer', provider_id: 'second', model: 'm-2', prompt: 'continue' })
  fireEvent.click(strip.getByText(action))
  await waitFor(() => expect(screen.queryByTestId('history-share-strip')).toBeNull())
  if (action === 'Cancel') {
    expect(input).toHaveValue('continue')
    expect(requests).toHaveLength(1)
  } else if (action === 'Share and send') {
    await waitFor(() => expect(requests).toHaveLength(2))
    expect(requests[1].path).toMatch(/old:prompt$/)
    expect(requests[1].body).toEqual({ ...requests[0].body, history_token: 'single-grant' })
  } else {
    await waitFor(() => expect(requests).toHaveLength(3))
    expect(requests[1].path).toMatch(/agent\/sessions$/)
    expect(requests[2].path).toMatch(/fresh:prompt$/)
    expect(requests[2].body).not.toHaveProperty('history_token')
    expect(useUIStore.getState().activeSessionId).toBe('fresh')
  }
})

it('switches the agent of a thread from the dropdown above the model search', async () => {
  mount()
  const button = screen.getByTestId('agent-model-picker')
  fireEvent.click(button)
  const menu = await screen.findByTestId('model-menu')
  const agentSelect = within(menu).getByTestId('model-menu-agent')
  const search = within(menu).getByTestId('model-menu-search')
  expect(agentSelect).toHaveTextContent('Writer')
  expect(agentSelect.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  // Looking at another agent changes nothing until one of its models is chosen.
  fireEvent.click(agentSelect)
  fireEvent.click(within(menu).getByTestId('model-menu-agent-cli'))
  expect(agentSelect).toHaveTextContent('CLI')
  expect(button).toHaveTextContent('original')

  fireEvent.change(search, { target: { value: 'gpt-next' } })
  fireEvent.click(await within(menu).findByRole('option', { name: 'Use “gpt-next”' }))
  await waitFor(() => expect(screen.queryByTestId('model-menu')).toBeNull())
  await waitFor(() => expect(button).toHaveTextContent('CLI · gpt-next'))
})

it('locks switching during execution', () => {
  mount('running')
  expect(screen.getByTestId('agent-model-picker')).toBeDisabled()
})

it('retains literal CLI arguments and limits overrides to supported executors', () => {
  const args = ['--title', 'a b', '', '"literal"', 'a\\b']
  expect(parseAgentArgs(JSON.stringify(args))).toEqual(args)
  expect(parseAgentArgs('["abc", 3]')).toBeNull()
  expect(supportsModel('headless_cli', '/bin/codex')).toBe(true)
  expect(supportsModel('headless_cli', '/bin/other')).toBe(false)
  expect(supportsModel('acp_remote', 'claude')).toBe(false)
})

it('preserves the staged task model and prompt on dispatch failure and retry', async () => {
  const requests = mount()
  act(() => useUIStore.getState().stageTaskDispatch({
    taskId: 'edit', taskTitle: 'Edit', priority: 'p1', attachedAssets: [], prompt: 'Review', entities: [{ kind: 'task', id: 'cover', title: 'Cover' }],
  }))
  fireEvent.click(screen.getByTestId('agent-model-picker'))
  const menu = await screen.findByTestId('model-menu')
  // A model that is not in any catalogue is typed straight into the menu's search box.
  fireEvent.change(within(menu).getByTestId('model-menu-search'), { target: { value: 'custom' } })
  fireEvent.click(await within(menu).findByRole('option', { name: 'Use “custom” on B' }))
  await waitFor(() => expect(screen.getByTestId('agent-model-picker')).toHaveTextContent('custom'))
  fireEvent.keyDown(screen.getByTestId('dispatch-prompt'), { key: 'Enter' })
  fireEvent.click(await screen.findByText(/retry/i))
  await waitFor(() => expect(useUIStore.getState().activeSessionId).toBe('task-run'))
  expect(requests[0].path).toMatch(/edit:run-agent$/)
  expect(requests[0].body).toMatchObject({ agent_id: 'writer', provider_id: 'second', model: 'custom',
    prompt_override: 'Review\n\n@[Cover](weft://task/cover)', workspace_context: { references: [{ kind: 'task', id: 'cover' }] } })
  expect(requests[1]).toEqual(requests[0])
})
