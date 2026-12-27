import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExternalMcpClientDTO, ExternalMcpPresetDTO } from '../../api/endpoints/mcpClients'
import * as api from '../../api/endpoints/v3Interop'
import type {
  ConnectHostSpecDTO,
  ConnectPlanDTO,
  MCPAppDescriptorDTO,
  PluginInfoDTO,
  StyleGuideDTO,
} from '../../api/endpoints/v3Interop'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { ConnectionSettings, ExtensionSettings } from '../settings/agentSections'
import { EcosystemConnectorsStrip } from './EcosystemConnectorsStrip'
import { ExternalMcpPanel } from './ExternalMcpPanel'
import { HostConnectPanel } from './HostConnectPanel'
import { McpAppsSandboxStage } from './McpAppsSandboxStage'
import { PluginsPacksPanel } from './PluginsPacksPanel'
import {
  groupConnectorPresets,
  hostMonogram,
  inspectBridgeFrame,
  ledStateForStatus,
  MCP_APP_FRAME_BYTE_CAP,
  paletteDots,
  resolveMcpAppUri,
  styleGuideCategories,
} from './v3InteropModel'

vi.mock('../../api/endpoints/v3Interop', async () => {
  const actual = await vi.importActual<typeof api>('../../api/endpoints/v3Interop')
  return {
    ...actual,
    listConnectHosts: vi.fn(),
    previewConnectHost: vi.fn(),
    checkConnectHost: vi.fn(),
    listMcpApps: vi.fn(),
    listPlugins: vi.fn(),
    reloadPlugins: vi.fn(),
    togglePlugin: vi.fn(),
    listPacks: vi.fn(),
    hostCheckAllMcpClients: vi.fn(),
    hostCheckMcpClient: vi.fn(),
  }
})

// ---- Fixtures ---------------------------------------------------------------------------------

const HOST_ROWS: Array<[string, string, 'overseas' | 'domestic', 'json' | 'toml' | 'form', 'native' | 'bridge' | 'fallback']> = [
  ['claude', 'Claude Desktop', 'overseas', 'json', 'native'],
  ['claude-code', 'Claude Code', 'overseas', 'json', 'fallback'],
  ['cursor', 'Cursor', 'overseas', 'json', 'native'],
  ['codex', 'OpenAI Codex CLI', 'overseas', 'toml', 'fallback'],
  ['vscode', 'Visual Studio Code', 'overseas', 'json', 'native'],
  ['windsurf', 'Windsurf', 'overseas', 'json', 'fallback'],
  ['zed', 'Zed', 'overseas', 'json', 'fallback'],
  ['agy', 'Antigravity (AGY)', 'overseas', 'json', 'native'],
  ['opencode', 'OpenCode', 'overseas', 'json', 'fallback'],
  ['dsh', 'DSH (Web Profile Only)', 'domestic', 'json', 'bridge'],
  ['workbuddy', 'WorkBuddy', 'domestic', 'json', 'bridge'],
  ['qwenwork', 'QwenWork', 'domestic', 'json', 'fallback'],
  ['doubao', 'Doubao (Manual Form)', 'domestic', 'form', 'fallback'],
  ['qoder', 'Qoder', 'domestic', 'json', 'fallback'],
]

const HOSTS: ConnectHostSpecDTO[] = HOST_ROWS.map(([id, name, category, format, ui]) => ({
  id,
  name,
  category,
  format,
  transport: format === 'form' ? 'manual' : id === 'dsh' ? 'http' : 'stdio',
  ui_support: ui,
  fallback_support: true,
  approval_support: true,
  config_path_hint: id === 'dsh' ? '<DSH_HOME>/profiles/web/package.json' : `~/.${id}/mcp.json`,
}))

function planFor(hostId: string, opts: api.ConnectPreviewOptions = {}): ConnectPlanDTO {
  if (hostId === 'doubao') {
    return {
      host: 'doubao',
      name: 'Doubao (Manual Form)',
      category: 'domestic',
      format: 'form',
      transport: 'manual',
      config_path_hint: 'Doubao Web/App -> MCP & Skill Import Form',
      dry_run: true,
      manual_only: true,
      exists: false,
      preview: '# Doubao Manual MCP Configuration Form\n',
      print_form_fields: [
        { key: 'server_name', label: 'Server Name', value: 'weft', required: true },
        {
          key: 'endpoint_url',
          label: 'Endpoint URL',
          value: 'http://127.0.0.1:18990/api/v1/mcp',
          required: true,
          hint: 'Loopback or Tailnet URL; never embed credentials in URL',
        },
        { key: 'protocol', label: 'UI Protocol', value: 'yeisme.mcp-app.v1', required: false },
      ],
    }
  }
  const entry = opts.http_mode
    ? { url: 'http://127.0.0.1:18990/api/v1/mcp' }
    : { command: 'weft', args: opts.allow_write ? ['mcp', '--allow-write'] : ['mcp'] }
  return {
    host: hostId,
    name: hostId,
    category: 'overseas',
    format: 'json',
    transport: 'stdio',
    config_path_hint: `~/.${hostId}/mcp.json`,
    dry_run: true,
    exists: hostId === 'cursor' || hostId === 'zed',
    cannot_merge: hostId === 'zed',
    backup_hint: hostId === 'cursor' ? 'mcp.json.bak-<timestamp>' : undefined,
    preview: JSON.stringify({ mcpServers: { weft: entry } }, null, 2),
  }
}

const APPS: MCPAppDescriptorDTO[] = [
  ['prototype-stage', 'ui://weft/prototype-stage/default', 'ui://weft/prototype-stage/{id}', 'Weft Prototype Stage'],
  ['library-picker', 'ui://weft/library-picker', 'ui://weft/library-picker', 'Weft Visual Library Picker'],
  ['asset-compare', 'ui://weft/asset-compare/default', 'ui://weft/asset-compare/{id}', 'Weft Asset Compare'],
  ['playbook-spec', 'ui://weft/playbook-spec/default', 'ui://weft/playbook-spec/{id}', 'Weft Playbook & DESIGN.md Specimen'],
].map(([id, uri, uriTemplate, name]) => ({
  id,
  uri,
  uriTemplate,
  name,
  description: `${name} micro-app`,
  mimeType: 'text/html;profile=mcp-app',
}))

const GUIDES: StyleGuideDTO[] = [
  ['swiss-editorial', 'Swiss Editorial Grid', 'editorial'],
  ['linear-dark', 'Linear Dark Precision', 'developer-tool'],
  ['warm-atelier', 'Warm Atelier Studio', 'studio'],
  ['brutalist-mono', 'Brutalist Mono Spec', 'experimental'],
  ['bento-saas', 'Bento Modular SaaS', 'saas'],
  ['magazine-cjk', 'Magazine CJK Typography', 'editorial'],
  ['ledger-fintech', 'Ledger Fintech Calm', 'fintech'],
  ['longform-essay', 'Longform Essay', 'editorial'],
  ['terminal-devtool', 'Terminal Devtool', 'developer-tool'],
  ['folio-portfolio', 'Folio Portfolio', 'portfolio'],
].map(([slug, name, category]) => ({
  slug,
  name,
  category,
  summary: `${name} summary.`,
  tags: [category, slug.split('-')[0]],
  source: 'builtin',
  content_md: `# ${name}\n\n- Ground: calm paper.\n- Ink: carbon.`,
  palette_hint: ['#FAF9F6', '#161513', '#A8482A'],
}))

const PLUGIN: PluginInfoDTO = {
  id: 'cjk-linter',
  slug: 'cjk-linter',
  name: 'CJK Punctuation Linter',
  version: '0.2.0',
  description: 'Flags orphan punctuation in CJK copy.',
  interop_schema: 'yeisme.plugin-interop.v1',
  capabilities: ['linter', 'enricher'],
  runtime: 'stdio-jsonrpc',
  enabled: false,
  env_allowlist: ['CJK_LINT_LEVEL'],
  source: 'plugins/cjk-linter/weft-plugin.json',
  valid: true,
}

const PRESET_IDS = [
  'figma',
  'stitch',
  'firecrawl',
  'github',
  'eikona',
  'sonora',
  'astralis',
  'muweave',
  'layerlab',
  'drivebridge',
  'lares',
  'notion',
  'lark-feishu',
  'linear',
]
const PRESETS: ExternalMcpPresetDTO[] = PRESET_IDS.map((id) => ({
  id,
  name: `${id} MCP`,
  category: 'design',
  description: `${id} connector`,
  transport: id === 'astralis' || id === 'figma' ? 'http' : 'stdio',
}))

// ---- Harness ----------------------------------------------------------------------------------

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return { qc, ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>) }
}

function postFromFrame(source: Window | null, data: unknown) {
  const ev = new MessageEvent('message', { data })
  Object.defineProperty(ev, 'source', { value: source })
  act(() => {
    window.dispatchEvent(ev)
  })
}

beforeEach(() => {
  // Module mocks keep their call history across tests unless cleared.
  vi.clearAllMocks()
  setStudioLocale('en')
  useUIStore.getState().clearToasts()
  vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  vi.mocked(api.listConnectHosts).mockResolvedValue({ hosts: HOSTS, total: HOSTS.length })
  vi.mocked(api.previewConnectHost).mockImplementation(async (hostId, opts) => planFor(hostId, opts))
  vi.mocked(api.checkConnectHost).mockImplementation(async (hostId) => ({
    connected: true,
    status: hostId === 'doubao' ? 'manual_setup_required' : 'ready',
    host: hostId,
    protocol: 'yeisme.mcp-app.v1',
    ui_support: 'native',
    fallback_support: true,
    approval_support: true,
    version: 'v0.3.0',
    hint: `Host ${hostId} supports yeisme.mcp-app.v1 (native UI, progressive fallback enabled).`,
  }))
  vi.mocked(api.listMcpApps).mockResolvedValue({ apps: APPS, total: APPS.length })
  vi.mocked(api.listPlugins).mockResolvedValue({ plugins: [PLUGIN], packs: [], style_guides: GUIDES })
  vi.mocked(api.listPacks).mockImplementation(async ({ q = '', tag = '' } = {}) => ({
    packs: [],
    templates: [],
    token_sets: [],
    style_guides: GUIDES.filter(
      (g) =>
        (!q || `${g.slug} ${g.name}`.toLowerCase().includes(q.toLowerCase())) && (!tag || g.category === tag),
    ),
  }))
  vi.mocked(api.togglePlugin).mockImplementation(async (id, enabled) => ({ plugin: { ...PLUGIN, id, enabled } }))
  vi.mocked(api.reloadPlugins).mockResolvedValue({ reloaded: true, plugins: [PLUGIN], packs: [], style_guides: GUIDES })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setStudioLocale('zh-CN')
})

// ---- HostConnectPanel -------------------------------------------------------------------------

describe('HostConnectPanel', () => {
  it('lists all 14 hosts and filters overseas (9) / domestic (5)', async () => {
    wrap(<HostConnectPanel />)
    const matrix = await screen.findByTestId('connect-host-matrix')
    await waitFor(() => expect(within(matrix).getAllByRole('button')).toHaveLength(14))
    expect(screen.getByTestId('connect-filter-all')).toHaveTextContent('14')
    expect(screen.getByTestId('connect-filter-overseas')).toHaveTextContent('9')
    expect(screen.getByTestId('connect-filter-domestic')).toHaveTextContent('5')

    fireEvent.click(screen.getByTestId('connect-filter-domestic'))
    expect(within(matrix).getAllByRole('button')).toHaveLength(5)
    expect(screen.getByTestId('connect-filter-domestic')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('connect-filter-overseas'))
    expect(within(matrix).getAllByRole('button')).toHaveLength(9)
    expect(within(matrix).queryByTestId('connect-host-doubao')).toBeNull()
  })

  it('previews the generated config, re-previews on switches and copies it', async () => {
    wrap(<HostConnectPanel />)
    fireEvent.click(await screen.findByTestId('connect-host-claude'))
    const well = await screen.findByTestId('connect-preview')
    expect(api.previewConnectHost).toHaveBeenCalledWith(
      'claude',
      { http_mode: false, allow_write: false, toolset: 'full' },
      expect.anything(),
    )
    expect(well.textContent).toContain('"command": "weft"')
    expect(screen.getByTestId('connect-host-claude')).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(screen.getByTestId('connect-http-mode'))
    await waitFor(() => expect(screen.getByTestId('connect-preview').textContent).toContain('"url"'))
    fireEvent.click(screen.getByTestId('connect-allow-write'))
    fireEvent.click(screen.getByTestId('connect-toolset'))
    fireEvent.click(await screen.findByRole('option', { name: /Core/ }))
    await waitFor(() =>
      expect(api.previewConnectHost).toHaveBeenLastCalledWith(
        'claude',
        { http_mode: true, allow_write: true, toolset: 'core' },
        expect.anything(),
      ),
    )

    fireEvent.click(screen.getByTestId('connect-copy-config'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith(expect.stringContaining('mcpServers')))
    // The command that writes the file keeps to the same choices. Over HTTP it only says where to.
    const command = () => screen.getByTestId('connect-command').textContent
    expect(command()).toBe(`weft connect claude --install --http --endpoint ${window.location.origin}/api/v1/mcp`)
    fireEvent.click(screen.getByTestId('connect-http-mode'))
    await waitFor(() => expect(command()).toBe('weft connect claude --install --allow-write --toolset core'))
    fireEvent.click(screen.getByTestId('connect-http-mode'))

    // Switches carry over to the next host; an existing file is to be backed up first.
    fireEvent.click(screen.getByTestId('connect-host-cursor'))
    await waitFor(() =>
      expect(api.previewConnectHost).toHaveBeenLastCalledWith(
        'cursor',
        { http_mode: true, allow_write: true, toolset: 'core' },
        expect.anything(),
      ),
    )
    expect(await screen.findByText(/Back it up first, for example as mcp\.json\.bak-<timestamp>/)).toBeInTheDocument()
  })

  it('offers no command where Weft cannot write the file, and says to add the entry by hand', async () => {
    wrap(<HostConnectPanel />)
    fireEvent.click(await screen.findByTestId('connect-host-zed'))
    expect(await screen.findByText(/has comments in it, so Weft cannot write into it/)).toBeInTheDocument()
    expect(screen.getByTestId('connect-preview')).toHaveTextContent('"weft"')
    expect(screen.queryByTestId('connect-command')).toBeNull()
  })

  it('renders the Doubao manual form sheet and the DSH web-profile safeguard', async () => {
    wrap(<HostConnectPanel />)
    fireEvent.click(await screen.findByTestId('connect-host-doubao'))
    const sheet = await screen.findByTestId('connect-form-sheet')
    expect(within(sheet).getByTestId('connect-form-field-endpoint_url')).toHaveTextContent('http://127.0.0.1:18990/api/v1/mcp')
    expect(within(sheet).getByTestId('connect-form-field-server_name')).toHaveTextContent('Required')
    expect(screen.queryByTestId('connect-http-mode')).toBeNull()
    expect(screen.queryByTestId('connect-preview')).toBeNull()
    fireEvent.click(within(sheet).getByTestId('connect-form-copy-endpoint_url'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith('http://127.0.0.1:18990/api/v1/mcp'))

    fireEvent.click(screen.getByTestId('connect-host-dsh'))
    const guard = await screen.findByTestId('connect-dsh-safeguard')
    expect(guard).toHaveTextContent('Web profile only')
    expect(guard).toHaveTextContent('profiles/web/package.json')
  })

  it('runs a host check and shows the state, protocol and version', async () => {
    wrap(<HostConnectPanel />)
    fireEvent.click(await screen.findByTestId('connect-host-claude'))
    await screen.findByTestId('connect-preview')
    fireEvent.click(screen.getByTestId('connect-host-check-btn'))
    const result = await screen.findByTestId('connect-check-result')
    expect(api.checkConnectHost).toHaveBeenCalledWith('claude')
    expect(result).toHaveTextContent('Ready')
    expect(result).toHaveTextContent('Protocol yeisme.mcp-app.v1')
    expect(result).toHaveTextContent('Version v0.3.0')
    // The line keeps the state after it is closed.
    fireEvent.click(screen.getByTestId('connect-host-claude'))
    expect(screen.queryByTestId('connect-detail')).toBeNull()
    expect(screen.getByTestId('connect-host-claude').closest('.weft-line')).toHaveTextContent('Ready')
  })
})

// ---- McpAppsSandboxStage ----------------------------------------------------------------------

describe('McpAppsSandboxStage', () => {
  it('stages the app in a sandbox="allow-scripts" iframe and never allows same-origin', async () => {
    wrap(<McpAppsSandboxStage />)
    const iframe = (await screen.findByTestId('mcp-app-iframe')) as HTMLIFrameElement
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe.getAttribute('src')).toBe(api.getMcpAppPreviewUrl('ui://weft/prototype-stage/default'))
    expect(iframe.getAttribute('src')).toBe('/api/v1/mcp-apps/preview?uri=ui%3A%2F%2Fweft%2Fprototype-stage%2Fdefault')
    expect(iframe).toHaveAttribute('title', 'Weft Prototype Stage, sandboxed preview')
    expect(screen.getByTestId('mcp-app-ribbon')).toHaveTextContent('sandbox="allow-scripts"')
    for (const app of APPS) expect(screen.getByTestId(`mcp-app-card-${app.id}`)).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('mcp-app-copy-uri'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith('ui://weft/prototype-stage/default'))

    const input = screen.getByTestId('mcp-app-target-input')
    fireEvent.change(input, { target: { value: 'proto_01' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() =>
      expect(screen.getByTestId('mcp-app-iframe').getAttribute('src')).toBe(
        api.getMcpAppPreviewUrl('ui://weft/prototype-stage/proto_01'),
      ),
    )
    expect(screen.getByTestId('mcp-app-iframe').getAttribute('sandbox')).toBe('allow-scripts')

    fireEvent.click(screen.getByTestId('mcp-app-card-library-picker'))
    expect(screen.queryByTestId('mcp-app-target-input')).toBeNull()
    expect(screen.getByTestId('mcp-app-iframe').getAttribute('src')).toBe(api.getMcpAppPreviewUrl('ui://weft/library-picker'))
  })

  it('logs only frames from its own iframe and verifies method, uri and capability nonce', async () => {
    wrap(<McpAppsSandboxStage />)
    const iframe = (await screen.findByTestId('mcp-app-iframe')) as HTMLIFrameElement
    const frameWindow = iframe.contentWindow
    expect(frameWindow).toBeTruthy()
    const uri = 'ui://weft/prototype-stage/default'
    const frame = (method: string, extra: Record<string, unknown> = {}) => ({
      jsonrpc: '2.0',
      id: `weft-${method}`,
      method,
      params: { protocol: 'yeisme.mcp-app.v1', uri, capability_nonce: 'nonce-a', ...extra },
    })

    postFromFrame(window, frame('ui/report-ready', { ready: true }))
    expect(screen.getByTestId('mcp-bridge-count')).toHaveTextContent('0 messages')

    postFromFrame(frameWindow, frame('ui/report-ready', { ready: true }))
    postFromFrame(frameWindow, frame('ui/update-model-context', { state: 'loading' }))
    postFromFrame(frameWindow, frame('ui/open-window'))
    postFromFrame(frameWindow, frame('ui/message', { capability_nonce: 'nonce-b' }))
    postFromFrame(frameWindow, { hello: 'world' })

    const inspector = screen.getByTestId('mcp-bridge-inspector')
    expect(screen.getByTestId('mcp-bridge-count')).toHaveTextContent('5 messages')
    const verdicts = within(inspector).getAllByText(/^(Verified|Blocked)$/).map((el) => el.textContent)
    // Newest first: shape, nonce, method blocked; then the two allowlisted frames.
    expect(verdicts).toEqual(['Blocked', 'Blocked', 'Blocked', 'Verified', 'Verified'])
    expect(screen.getByTestId('mcp-bridge-allow-ui/report-ready')).toHaveTextContent('1')
    expect(screen.getByTestId('mcp-bridge-allow-ui/update-model-context')).toHaveTextContent('1')
    expect(screen.getByTestId('mcp-bridge-allow-ui/message')).toHaveTextContent('0')

    const second = screen.getByTestId('mcp-bridge-frame-2')
    fireEvent.click(within(second).getByRole('button'))
    expect(within(second).getByRole('button')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('mcp-bridge-payload-2')).toHaveTextContent('"state": "loading"')

    const nonceFrame = screen.getByTestId('mcp-bridge-frame-4')
    fireEvent.click(within(nonceFrame).getByRole('button'))
    expect(nonceFrame).toHaveTextContent('its check code changed')

    fireEvent.click(screen.getByTestId('mcp-app-reload'))
    expect(screen.getByTestId('mcp-bridge-count')).toHaveTextContent('0 messages')
  })
})

// ---- EcosystemConnectorsStrip ------------------------------------------------------------------

describe('EcosystemConnectorsStrip', () => {
  const clients = ['astralis', 'figma', 'lares'].map(
    (id) => ({ id, name: `${id} MCP`, transport: 'http', has_secret: true, enabled: true }) as ExternalMcpClientDTO,
  )

  it('lists what is connected apart from what can be, and checks one or all', async () => {
    vi.mocked(api.hostCheckAllMcpClients).mockResolvedValue({
      total: 3,
      items: [
        { connected: true, server_id: 'astralis', status: 'online', tool_count: 12, latency_ms: 41, checked_at: '2026-12-21T10:00:00Z' },
        { connected: false, server_id: 'figma', status: 'offline', tool_count: 0, latency_ms: 3, checked_at: '2026-12-21T10:00:00Z', message: 'connection refused' },
        { connected: false, server_id: 'lares', status: 'error', tool_count: 0, latency_ms: 9, checked_at: '2026-12-21T10:00:00Z' },
      ],
    })
    vi.mocked(api.hostCheckMcpClient).mockResolvedValue({
      connected: true,
      server_id: 'figma',
      status: 'online',
      tool_count: 5,
      latency_ms: 18,
      checked_at: '2026-12-21T10:01:00Z',
    })
    const onAdd = vi.fn()
    const onToggle = vi.fn()
    const onRemove = vi.fn()
    wrap(<EcosystemConnectorsStrip presets={PRESETS} clients={clients} adding={false} reports={{}} onAddPreset={onAdd} onAddByHand={vi.fn()}
      onToggle={onToggle} onTest={vi.fn()} onRemove={onRemove} />)
    const choose = (id: string, item: string) => {
      fireEvent.click(screen.getByTestId(`external-mcp-more-${id}`))
      fireEvent.click(screen.getByTestId(`context-menu-item-${item}`))
    }

    const eco = screen.getByTestId('eco-group-ecosystem')
    const design = screen.getByTestId('eco-group-design')
    expect(within(eco).getAllByTestId(/^external-mcp-preset-/).map((el) => el.dataset.testid)).toEqual(
      ['muweave', 'layerlab', 'drivebridge'].map((id) => `external-mcp-preset-${id}`),
    )
    expect(within(design).getAllByTestId(/^external-mcp-preset-/)).toHaveLength(8)
    expect(screen.getAllByTestId(/^external-mcp-row-/)).toHaveLength(3)
    expect(screen.getByTestId('eco-redacted')).toHaveTextContent('A check never returns a key')
    expect(screen.getByTestId('eco-status-astralis')).toHaveTextContent('Not checked yet')

    fireEvent.click(screen.getByTestId('eco-check-all'))
    await waitFor(() => expect(screen.getByTestId('eco-status-astralis')).toHaveTextContent('Online'))
    expect(api.hostCheckAllMcpClients).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('eco-latency-astralis')).toHaveTextContent('41 ms')
    expect(screen.getByTestId('external-mcp-row-astralis')).toHaveTextContent('12 tools')
    expect(screen.getByTestId('eco-status-astralis')).toHaveAttribute('data-tone', 'ok')
    expect(screen.getByTestId('eco-status-figma')).toHaveTextContent('Offline')
    expect(screen.getByTestId('external-mcp-row-figma')).toHaveTextContent('connection refused')
    expect(screen.getByTestId('eco-status-lares')).toHaveTextContent('Error')
    expect(screen.getByTestId('eco-summary')).toHaveTextContent('1 of 3 online')

    choose('figma', 'check')
    await waitFor(() => expect(screen.getByTestId('eco-latency-figma')).toHaveTextContent('18 ms'))
    expect(api.hostCheckMcpClient).toHaveBeenCalledWith('figma')
    expect(screen.getByTestId('eco-summary')).toHaveTextContent('2 of 3 online')

    fireEvent.click(screen.getByTestId('eco-add-muweave'))
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 'muweave' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Toggle lares' }))
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ id: 'lares' }), false)
    choose('lares', 'remove')
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 'lares' }))
  })
})

// ---- ExternalMcpPanel --------------------------------------------------------------------------

describe('ExternalMcpPanel', () => {
  it('adds from a preset and by hand, switches off, lists the tools and asks before removing', async () => {
    let clients: Array<Record<string, unknown>> = []
    const sent: Array<{ method: string; path: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
      if (method !== 'GET') sent.push({ method, path, body })
      if (path === '/api/v1/mcp/client-presets') return Response.json({ items: PRESETS, total: PRESETS.length })
      if (path.endsWith(':test')) {
        return Response.json({ ok: true, server_id: 'figma', latency_ms: 7, tool_count: 1,
          tools: [{ server_id: 'figma', name: 'set_frame', full_name: 'mcp_figma_set_frame', read_only: false }] })
      }
      if (method === 'DELETE') {
        clients = clients.filter((c) => !path.endsWith(`/${String(c.id)}`))
        return Response.json({ deleted: true, id: 'figma' })
      }
      if (method === 'POST') {
        const saved: Record<string, unknown> = { ...body, has_secret: false, ...(body?.id === 'figma' ? { headers: { 'X-Team': 'design' } } : {}) }
        clients = [...clients.filter((c) => c.id !== saved.id), saved]
        return Response.json(saved)
      }
      return Response.json({ items: clients, total: clients.length })
    })
    wrap(<ExternalMcpPanel />)
    const last = () => sent[sent.length - 1]

    await waitFor(() => expect(screen.getByTestId('eco-add-figma')).toBeEnabled())
    fireEvent.click(screen.getByTestId('eco-add-figma'))
    await screen.findByTestId('external-mcp-row-figma')
    expect(last()).toMatchObject({ path: '/api/v1/mcp/clients', body: { id: 'figma', preset_id: 'figma', transport: 'http', enabled: true } })

    fireEvent.click(screen.getByTestId('external-mcp-add-btn'))
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'My-Search' } })
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'http://127.0.0.1:9000/mcp' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByTestId('external-mcp-row-my-search')
    expect(last().body).toMatchObject({ id: 'my-search', name: 'my-search', transport: 'http', url: 'http://127.0.0.1:9000/mcp' })
    expect(screen.queryByTestId('external-mcp-form')).toBeNull()

    // Headers were set from outside the page: switching a service off keeps them.
    fireEvent.click(screen.getByRole('switch', { name: 'Toggle figma' }))
    await waitFor(() => expect(last().body).toMatchObject({ id: 'figma', enabled: false, headers: { 'X-Team': 'design' } }))

    const choose = (item: string) => {
      fireEvent.click(screen.getByTestId('external-mcp-more-figma'))
      fireEvent.click(screen.getByTestId(`context-menu-item-${item}`))
    }
    choose('test')
    expect(await screen.findByTestId('external-mcp-report-figma')).toHaveTextContent('1 tool · 7 ms')
    expect(screen.getByTestId('external-mcp-report-figma')).toHaveTextContent('set_frame (writes)')

    choose('remove')
    expect(sent.some((r) => r.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByTestId('external-mcp-remove-yes'))
    await waitFor(() => expect(screen.queryByTestId('external-mcp-row-figma')).toBeNull())
    expect(last()).toMatchObject({ method: 'DELETE', path: '/api/v1/mcp/clients/figma' })
  })
})

// ---- PluginsPacksPanel ------------------------------------------------------------------------

describe('PluginsPacksPanel', () => {
  it('lists L3 plugins and toggles one through the API', async () => {
    wrap(<PluginsPacksPanel />)
    const row = await screen.findByTestId('plugin-row-cjk-linter')
    expect(row).toHaveTextContent('CJK Punctuation Linter')
    expect(row).toHaveTextContent('its own process')
    expect(row).toHaveTextContent('Does: adds details, checks')
    expect(row).toHaveTextContent('CJK_LINT_LEVEL')
    const toggle = screen.getByTestId('plugin-toggle-cjk-linter')
    expect(toggle).not.toBeChecked()

    fireEvent.click(toggle)
    await waitFor(() => expect(api.togglePlugin).toHaveBeenCalledWith('cjk-linter', true))
    await waitFor(() => expect(screen.getByTestId('plugin-toggle-cjk-linter')).toBeChecked())
    expect(useUIStore.getState().toasts.some((t) => t.title === 'CJK Punctuation Linter enabled')).toBe(true)

    fireEvent.click(screen.getByTestId('plugins-reload'))
    await waitFor(() => expect(api.reloadPlugins).toHaveBeenCalledTimes(1))
  })

  it('shows the setup card when no plugin is installed', async () => {
    vi.mocked(api.listPlugins).mockResolvedValue({ plugins: [], packs: [], style_guides: GUIDES })
    wrap(<PluginsPacksPanel />)
    const empty = await screen.findByTestId('plugins-empty')
    expect(empty).toHaveTextContent('${WEFT_DATA}/plugins/<slug>/weft-plugin.json')
    expect(empty).toHaveTextContent('yeisme.plugin-interop.v1')
    fireEvent.click(screen.getByTestId('plugins-copy-manifest'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith(expect.stringContaining('"interop_schema"')))
  })

  it('renders the 10 curated style guides, searches and filters through /packs', async () => {
    wrap(<PluginsPacksPanel />)
    const shelf = await screen.findByTestId('style-guide-shelf')
    await waitFor(() => expect(within(shelf).getAllByRole('article')).toHaveLength(10))
    expect(api.listPacks).toHaveBeenCalledWith({ q: '', tag: '' }, expect.anything())
    const card = screen.getByTestId('style-guide-swiss-editorial')
    expect(within(card).getByRole('img', { name: 'Swiss Editorial Grid specimen' })).toBeInTheDocument()
    expect(card).toHaveTextContent('Editorial')
    expect(screen.getByTestId('style-guide-tag-editorial')).toHaveTextContent('3')

    fireEvent.click(screen.getByTestId('style-guide-preview-swiss-editorial'))
    expect(screen.getByTestId('style-guide-sheet-swiss-editorial')).toHaveTextContent('Ground: calm paper.')
    fireEvent.click(screen.getByTestId('style-guide-more-swiss-editorial'))
    fireEvent.click(screen.getByTestId('context-menu-item-copy'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith(expect.stringContaining('# Swiss Editorial Grid')))

    fireEvent.change(screen.getByTestId('style-guide-search'), { target: { value: 'cjk' } })
    await waitFor(() => expect(api.listPacks).toHaveBeenCalledWith({ q: 'cjk', tag: '' }, expect.anything()))
    await waitFor(() => expect(within(shelf).getAllByRole('article')).toHaveLength(1))
    expect(screen.getByTestId('style-guide-magazine-cjk')).toBeInTheDocument()

    fireEvent.change(screen.getByTestId('style-guide-search'), { target: { value: '' } })
    fireEvent.click(screen.getByTestId('style-guide-tag-developer-tool'))
    await waitFor(() => expect(api.listPacks).toHaveBeenCalledWith({ q: '', tag: 'developer-tool' }, expect.anything()))
    await waitFor(() => expect(within(shelf).getAllByRole('article')).toHaveLength(2))
  })
})

// ---- In the settings --------------------------------------------------------------------------

describe('connections and extensions in the settings', () => {
  it('asks for hosts and apps only when somebody looks at them', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    )
    const first = wrap(<ConnectionSettings />)
    expect(screen.getByTestId('mcp-view-server')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('external-mcp-panel')).toBeInTheDocument()
    expect(api.listConnectHosts).not.toHaveBeenCalled()
    expect(api.listMcpApps).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('mcp-view-connect'))
    expect(await screen.findByTestId('host-connect-panel')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('mcp-view-apps'))
    expect(await screen.findByTestId('mcp-apps-stage')).toBeInTheDocument()

    first.unmount()
    wrap(<ExtensionSettings />)
    expect(await screen.findByTestId('plugins-packs-panel')).toBeInTheDocument()
    await screen.findByTestId('plugin-row-cjk-linter')
  })
})

// ---- Pure model -------------------------------------------------------------------------------

describe('v3InteropModel', () => {
  it('groups presets into the five ecosystem apps and the rest', () => {
    const { ecosystem, design } = groupConnectorPresets(PRESETS)
    expect(ecosystem.map((p) => p.id)).toEqual(['astralis', 'muweave', 'layerlab', 'drivebridge', 'lares'])
    expect(design.map((p) => p.id)).toEqual(['figma', 'stitch', 'firecrawl', 'github', 'eikona', 'sonora', 'notion', 'lark-feishu', 'linear'])
  })

  it('maps statuses to LED states and builds host monograms', () => {
    expect(['online', 'ready', 'offline', 'manual_setup_required', 'error', 'unsupported_host', 'disabled', undefined].map(ledStateForStatus)).toEqual(
      ['online', 'online', 'warn', 'warn', 'error', 'error', 'idle', 'idle'],
    )
    expect(['Claude Desktop', 'Cursor', 'WorkBuddy', 'Antigravity (AGY)', 'Zed'].map(hostMonogram)).toEqual(['CD', 'CU', 'WB', 'AN', 'ZE'])
  })

  it('inspects bridge frames: shape, byte cap, allowlist, uri and nonce', () => {
    const ctx = { uri: 'ui://weft/library-picker', pinnedNonce: 'n1' }
    const ok = { jsonrpc: '2.0', id: 7, method: 'ui/message', params: { uri: ctx.uri, capability_nonce: 'n1' } }
    expect(inspectBridgeFrame(ok, ctx)).toMatchObject({ verified: true, id: '7', method: 'ui/message', nonce: 'n1' })
    expect(inspectBridgeFrame('nope', ctx).reason).toBe('shape')
    expect(inspectBridgeFrame({ ...ok, jsonrpc: '1.0' }, ctx).reason).toBe('shape')
    expect(inspectBridgeFrame({ ...ok, method: 'ui/eval' }, ctx).reason).toBe('method')
    expect(inspectBridgeFrame({ ...ok, params: { uri: 'ui://weft/asset-compare/x' } }, ctx).reason).toBe('uri')
    expect(inspectBridgeFrame({ ...ok, params: { uri: ctx.uri, capability_nonce: 'n2' } }, ctx).reason).toBe('nonce')
    expect(inspectBridgeFrame({ ...ok, params: { blob: 'x'.repeat(MCP_APP_FRAME_BYTE_CAP) } }, ctx).reason).toBe('size')
  })

  it('resolves templated URIs only for valid target ids', () => {
    expect(resolveMcpAppUri(APPS[0], 'proto_01')).toBe('ui://weft/prototype-stage/proto_01')
    expect(resolveMcpAppUri(APPS[0], '')).toBe('ui://weft/prototype-stage/default')
    expect(resolveMcpAppUri(APPS[0], '../etc')).toBe('ui://weft/prototype-stage/default')
    expect(resolveMcpAppUri(APPS[1], 'x')).toBe('ui://weft/library-picker')
  })

  it('derives style-guide categories and keeps only hex palette dots', () => {
    expect(styleGuideCategories(GUIDES).slice(0, 2)).toEqual([
      { value: 'editorial', count: 3 },
      { value: 'developer-tool', count: 2 },
    ])
    expect(paletteDots(['#FFF', 'red', '#0E1015', '#8FA9F2', '#000'])).toEqual(['#FFF', '#0E1015', '#8FA9F2'])
  })
})
