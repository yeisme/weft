import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { AgentProviderDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { translateModelMenu } from '../../i18n/modelMenuCopy'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import type { AgentTarget } from './agentTarget'
import { ModelMenu } from './ModelMenu'
import { buildMenuSections } from './modelMenuSections'
import type { Catalog } from './useModelCatalog'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setStudioLocale('en')
})

const t = (key: Parameters<typeof translateModelMenu>[1], params?: Record<string, string | number>) =>
  translateModelMenu('en', key, params)
const kindLabel = (kind: AgentProviderDTO['kind']) => kind

const agent = (patch: Partial<AcpAgentDTO>): AcpAgentDTO => ({
  id: 'a', slug: 'a', name: 'Agent', kind: 'headless_cli', command: '/bin/codex', sandbox_mode: 'read_only',
  max_concurrency: 1, timeout_sec: 60, enabled: true, builtin: false, status: 'idle', ...patch,
})
const provider = (patch: Partial<AgentProviderDTO>): AgentProviderDTO => ({
  id: 'p', name: 'P', kind: 'openai', default_model: 'base', is_default: false, has_api_key: true,
  created_at: '', updated_at: '', ...patch,
})
const catalog = (patch: Partial<Catalog> = {}): Catalog => ({ models: [], status: 'ready', retry: () => undefined, ...patch })

describe('buildMenuSections', () => {
  it('shows a single offline row for a BYOK agent without providers', () => {
    const sections = buildMenuSections({
      agent: agent({ id: 'weft-byok', kind: 'byok', command: '' }), providers: [], catalogs: [], agentCatalog: catalog(),
      target: { agent_id: 'weft-byok' }, query: '', t, kindLabel,
    })
    expect(sections).toHaveLength(1)
    expect(sections[0].rows).toMatchObject([{ label: 'Local tools (offline)', selected: true }])
    expect(sections[0].rows[0].model).toBeUndefined()
  })

  it('lists each provider with its default tag, keeps an unlisted current model visible and offers custom rows per provider', () => {
    const providers = [provider({ id: 'a', name: 'A', is_default: true, default_model: 'a-1' }), provider({ id: 'b', name: 'B', default_model: 'b-1', has_api_key: false })]
    const catalogs = [
      catalog({ models: [{ id: 'a-1', label: 'a-1', isDefault: true }, { id: 'a-2', label: 'a-2' }] }),
      catalog({ models: [{ id: 'b-1', label: 'b-1', isDefault: true }], status: 'fallback', reason: 'no-key' }),
    ]
    const target: AgentTarget = { agent_id: 'weft-byok', provider_id: 'a', model: 'legacy' }
    const sections = buildMenuSections({
      agent: agent({ id: 'weft-byok', kind: 'byok', command: '' }), providers, catalogs, agentCatalog: catalog(), target, query: 'nova', t, kindLabel,
    })
    expect(sections.map((s) => s.title)).toEqual(['A', 'B'])
    expect(sections[0].rows.map((r) => r.label)).toEqual(['Use “nova” on A'])
    expect(sections[1].tags).toEqual(['No API key'])

    const full = buildMenuSections({
      agent: agent({ id: 'weft-byok', kind: 'byok', command: '' }), providers, catalogs, agentCatalog: catalog(), target, query: '', t, kindLabel,
    })
    expect(full[0].rows.map((r) => r.model)).toEqual(['legacy', 'a-1', 'a-2'])
    expect(full[0].rows[0].selected).toBe(true)
    expect(full[0].rows[1].tag).toBe('Default')
    expect(full[0].tags).toEqual(['Default'])
  })

  it('offers the agent default plus reported models, and a custom row only for agents that accept a model', () => {
    const codex = agent({ id: 'codex', kind: 'headless_cli', command: '/usr/bin/codex' })
    const sections = buildMenuSections({
      agent: codex, providers: [], catalogs: [], agentCatalog: catalog({ models: [{ id: 'fast', label: 'Fast' }] }),
      target: { agent_id: 'codex' }, query: 'zz', t, kindLabel,
    })
    expect(sections[0].rows.map((r) => r.label)).toEqual(['Use “zz”'])

    const idle = buildMenuSections({
      agent: codex, providers: [], catalogs: [], agentCatalog: catalog({ models: [{ id: 'fast', label: 'Fast' }] }),
      target: { agent_id: 'codex' }, query: '', t, kindLabel,
    })
    expect(idle[0].rows.map((r) => [r.label, r.selected])).toEqual([['Agent default', true], ['Fast', false]])

    const remote = buildMenuSections({
      agent: agent({ id: 'r', kind: 'acp_remote', command: '' }), providers: [], catalogs: [], agentCatalog: catalog(),
      target: { agent_id: 'r' }, query: 'zz', t, kindLabel,
    })
    expect(remote[0].rows).toHaveLength(0)
    expect(remote[0].note).toBe('This agent chooses its own model.')
  })

  it('reports a quiet note with retry when an ACP agent did not report models', () => {
    const retry = vi.fn()
    const sections = buildMenuSections({
      agent: agent({ id: 'acp', kind: 'acp_stdio', command: 'agent-acp' }), providers: [], catalogs: [],
      agentCatalog: catalog({ status: 'fallback', reason: 'probe', message: 'command not found in PATH', retry }),
      target: { agent_id: 'acp', model: 'mine' }, query: '', t, kindLabel,
    })
    expect(sections[0].note).toMatch(/didn’t report its models/)
    expect(sections[0].noteTitle).toBe('command not found in PATH')
    expect(sections[0].rows.map((r) => r.model)).toEqual([undefined, 'mine'])
    sections[0].retry?.()
    expect(retry).toHaveBeenCalled()
  })
})

function Harness({ agents, target, onSelect = () => undefined, onClose = () => undefined }: {
  agents: AcpAgentDTO[]; target?: AgentTarget; onSelect?: (t: AgentTarget) => void; onClose?: () => void
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  return <>
    <button ref={anchor} type="button">anchor</button>
    <ModelMenu agents={agents} current={agents[0]} target={target} anchorRef={anchor} onSelect={onSelect} onClose={onClose} />
  </>
}

function mountMenu(props: Parameters<typeof Harness>[0], fetchImpl: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  setStudioLocale('en')
  const qc = createStudioQueryClient()
  qc.setQueryData(queryKeys.providers, { items: [provider({ id: 'p', name: 'Main', default_model: 'base', is_default: true })] })
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${String(url)}`)
    return fetchImpl(String(url), init)
  }))
  render(<QueryClientProvider client={qc}><Harness {...props} /></QueryClientProvider>)
  return calls
}

describe('ModelMenu', () => {
  const byok = agent({ id: 'weft-byok', name: 'Weft BYOK', kind: 'byok', command: '' })
  const acp = agent({ id: 'acp', name: 'Gemini ACP', kind: 'acp_stdio', command: 'gemini-acp' })

  it('asks an ACP agent for its models only after it is picked in the dropdown, and applies the model immediately', async () => {
    const onSelect = vi.fn()
    const calls = mountMenu({ agents: [byok, acp], target: { agent_id: 'weft-byok', provider_id: 'p', model: 'base' }, onSelect }, (url) => {
      if (url.endsWith('/acp/agents/acp:models')) {
        return Response.json({ id: 'acp', slug: 'acp', source: 'probe', models: [{ id: 'fast', name: 'Fast' }, { id: 'deep' }] })
      }
      return Response.json({ models: ['base', 'live-2'] })
    })
    const menu = await screen.findByTestId('model-menu')
    expect(await within(menu).findByRole('option', { name: /live-2/ })).toBeVisible()
    expect(calls.some((c) => c.includes(':models'))).toBe(false)

    fireEvent.click(within(menu).getByTestId('model-menu-agent'))
    fireEvent.click(within(menu).getByTestId('model-menu-agent-acp'))
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.click(await within(menu).findByRole('option', { name: 'Fast' }))
    expect(calls).toContain('POST /api/v1/acp/agents/acp:models')
    expect(onSelect).toHaveBeenCalledWith({ agent_id: 'acp', provider_id: undefined, model: 'fast' })
  })

  it('browses agents in one vertical list that says which is shown, which answers the thread and what kind each is', async () => {
    const cli = agent({ id: 'claude', name: 'Claude Code with a deliberately long workspace name', kind: 'headless_cli', command: 'claude' })
    mountMenu({ agents: [byok, acp, cli], target: { agent_id: 'weft-byok', provider_id: 'p', model: 'base' } }, (url) =>
      url.includes(':models') ? Response.json({ models: [] }) : Response.json({ models: ['base'] }))
    const menu = await screen.findByTestId('model-menu')
    // The old horizontal pill row clipped the last agent at 360px.
    expect(within(menu).queryByRole('tablist')).toBeNull()

    const trigger = within(menu).getByTestId('model-menu-agent')
    expect(trigger).toHaveTextContent('Weft BYOK')
    expect(trigger).toHaveTextContent('BYOK')
    expect(trigger).toHaveAccessibleName('Agent: Weft BYOK (This thread)')
    expect(trigger.querySelector('[data-in-thread]')).toHaveAttribute('data-in-thread', 'true')
    expect(within(menu).queryByTestId('model-menu-agent-list')).toBeNull()

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const list = within(menu).getByTestId('model-menu-agent-list')
    // It opens over the model search, which comes later in the DOM: without its own layer the field paints through it.
    expect(list.className.split(/\s+/)).toContain('z-10')
    const options = within(list).getAllByRole('option')
    expect(options.map((o) => o.dataset.testid)).toEqual(['weft-byok', 'acp', 'claude'].map((id) => `model-menu-agent-${id}`))
    expect(options.map((o) => o.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(options.map((o) => o.lastElementChild?.textContent)).toEqual(['BYOK', 'ACP', 'CLI'])
    expect(options[0]).toHaveTextContent('This thread')
    expect(options[2]).not.toHaveTextContent('This thread')
    // Long names wrap: nothing in a row is cut off.
    for (const option of options) expect(option.innerHTML).not.toContain('truncate')

    fireEvent.click(options[2])
    expect(within(menu).queryByTestId('model-menu-agent-list')).toBeNull()
    expect(trigger).toHaveTextContent('Claude Code with a deliberately long workspace name')
    expect(trigger.querySelector('[data-in-thread]')).toHaveAttribute('data-in-thread', 'false')
    expect(within(menu).getByTestId('model-menu-search')).toHaveFocus()
  })

  it('drives the agent dropdown from the keyboard and lets Escape close one layer at a time', async () => {
    const cli = agent({ id: 'claude', name: 'Claude', kind: 'headless_cli', command: 'claude' })
    const onClose = vi.fn()
    mountMenu({ agents: [byok, acp, cli], target: { agent_id: 'weft-byok', provider_id: 'p', model: 'base' }, onClose }, (url) =>
      url.includes(':models') ? Response.json({ models: [] }) : Response.json({ models: ['base'] }))
    const menu = await screen.findByTestId('model-menu')
    const trigger = within(menu).getByTestId('model-menu-agent')
    const activeId = () => document.getElementById(trigger.getAttribute('aria-activedescendant') ?? '')?.dataset.testid

    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    expect(activeId()).toBe('model-menu-agent-weft-byok')
    fireEvent.keyDown(trigger, { key: 'ArrowUp' })
    expect(activeId()).toBe('model-menu-agent-claude')
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    expect(activeId()).toBe('model-menu-agent-acp')
    expect(trigger).toHaveFocus()

    fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(within(menu).queryByTestId('model-menu-agent-list')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(trigger).toHaveTextContent('Weft BYOK')
    expect(trigger).toHaveFocus()

    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.keyDown(trigger, { key: 'End' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(trigger).toHaveTextContent('Claude')
    expect(within(menu).queryByTestId('model-menu-agent-list')).toBeNull()

    fireEvent.keyDown(within(menu).getByTestId('model-menu-search'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('names the only agent without offering a list of one', async () => {
    mountMenu({ agents: [byok], target: { agent_id: 'weft-byok', provider_id: 'p', model: 'base' } }, () => Response.json({ models: ['base'] }))
    const menu = await screen.findByTestId('model-menu')
    const label = within(menu).getByTestId('model-menu-agent')
    expect(label).toHaveTextContent('Weft BYOK')
    expect(within(label).queryByRole('button')).toBeNull()
    expect(label).not.toHaveAttribute('aria-haspopup')
  })

  it('falls back quietly when the agent reports nothing and still lets the user keep its default', async () => {
    const onSelect = vi.fn()
    mountMenu({ agents: [acp], target: { agent_id: 'acp' }, onSelect }, () =>
      Response.json({ id: 'acp', slug: 'acp', source: 'unavailable', models: [], message: 'command not found in PATH' }))
    const menu = await screen.findByTestId('model-menu')
    expect(await within(menu).findByText(/didn’t report its models/)).toBeVisible()
    fireEvent.click(within(menu).getByRole('option', { name: /Agent default/ }))
    expect(onSelect).toHaveBeenCalledWith({ agent_id: 'acp', provider_id: undefined, model: undefined })
  })

  it('selects with the keyboard from the search box and closes on Escape without leaking the key', async () => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    const seen: string[] = []
    const outside = (event: KeyboardEvent) => { seen.push(event.key) }
    window.addEventListener('keydown', outside)
    mountMenu({ agents: [byok], target: { agent_id: 'weft-byok', provider_id: 'p', model: 'base' }, onSelect, onClose }, () =>
      Response.json({ models: ['base', 'next'] }))
    const menu = await screen.findByTestId('model-menu')
    const search = within(menu).getByTestId('model-menu-search')
    await within(menu).findByRole('option', { name: /next/ })
    expect(search).toHaveFocus()
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith({ agent_id: 'weft-byok', provider_id: 'p', model: 'next' })
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    // Arrow/Enter reach other listeners as usual; Escape is consumed by the menu so a drawer or lightbox stays open.
    expect(seen).toEqual(['ArrowDown', 'Enter'])
    window.removeEventListener('keydown', outside)
  })

  it('closes when pointer or focus leaves the menu, but not for its own trigger', async () => {
    const onClose = vi.fn()
    mountMenu({ agents: [byok], target: { agent_id: 'weft-byok', provider_id: 'p', model: 'base' }, onClose }, () =>
      Response.json({ models: ['base'] }))
    await screen.findByTestId('model-menu')
    fireEvent.focusIn(screen.getByRole('button', { name: 'anchor' }))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'anchor' }))
    expect(onClose).not.toHaveBeenCalled()
    const elsewhere = document.createElement('button')
    document.body.append(elsewhere)
    fireEvent.pointerDown(elsewhere)
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.focusIn(elsewhere)
    expect(onClose).toHaveBeenCalledTimes(2)
    elsewhere.remove()
  })

  it('renders as a bottom sheet on phones and leaves dismissal to the sheet', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
    }))
    const onClose = vi.fn()
    const onSelect = vi.fn()
    mountMenu({ agents: [byok], target: { agent_id: 'weft-byok', provider_id: 'p', model: 'base' }, onClose, onSelect }, () =>
      Response.json({ models: ['base', 'next'] }))
    expect(await screen.findByTestId('model-menu-sheet')).toBeInTheDocument()
    const elsewhere = document.createElement('button')
    document.body.append(elsewhere)
    fireEvent.pointerDown(elsewhere)
    fireEvent.focusIn(elsewhere)
    expect(onClose).not.toHaveBeenCalled()
    elsewhere.remove()
    fireEvent.click(await screen.findByRole('option', { name: /next/ }))
    expect(onSelect).toHaveBeenCalledWith({ agent_id: 'weft-byok', provider_id: 'p', model: 'next' })
  })

  it('shows the saved default and a no-key note without calling the provider when no key is stored', async () => {
    setStudioLocale('en')
    const qc = createStudioQueryClient()
    qc.setQueryData(queryKeys.providers, { items: [provider({ id: 'p', name: 'Main', default_model: 'only', has_api_key: false, is_default: true })] })
    const fetchMock = vi.fn(async () => Response.json({ models: [] }))
    vi.stubGlobal('fetch', fetchMock)
    render(<QueryClientProvider client={qc}><Harness agents={[byok]} target={{ agent_id: 'weft-byok', provider_id: 'p', model: 'only' }} /></QueryClientProvider>)
    const menu = await screen.findByTestId('model-menu')
    expect(within(menu).getByRole('option', { name: /only/ })).toBeVisible()
    expect(within(menu).getByText('No API key')).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
