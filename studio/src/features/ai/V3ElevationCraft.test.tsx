import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../api/endpoints/v3Interop'
import type { ConnectHostSpecDTO, ConnectPlanDTO, MCPAppDescriptorDTO, PluginInfoDTO, StyleGuideDTO } from '../../api/endpoints/v3Interop'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { HostConnectPanel } from './HostConnectPanel'
import { McpAppsSandboxStage } from './McpAppsSandboxStage'
import { PluginsPacksPanel } from './PluginsPacksPanel'
import { groupHostsByTier, leadSpecimenCount, splitConfigPath } from './v3InteropModel'
import {
  contrastRatio,
  formatRatio,
  patchTokens,
  previewDtcgTokens,
  sniffHtmlColors,
  specimenPalette,
  specimenRecipe,
  wcagGrade,
} from './v3SpecimenModel'
import { DTCG_SAMPLE } from '../prototypes/dtcgSample'

/** The elevation pass: switchboard bays, guided Doubao sheet, DSH seal, bridge channels and probes, cartridges, specimens. */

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
  }
})

const host14 = (id: string, name: string, category: 'overseas' | 'domestic', ui: ConnectHostSpecDTO['ui_support'], format: ConnectHostSpecDTO['format'] = 'json'): ConnectHostSpecDTO => ({
  id,
  name,
  category,
  format,
  transport: format === 'form' ? 'manual' : 'stdio',
  ui_support: ui,
  fallback_support: true,
  approval_support: true,
  config_path_hint: id === 'dsh' ? '<DSH_HOME>/profiles/web/package.json' : `~/.${id}/mcp.json`,
})

const HOSTS: ConnectHostSpecDTO[] = [
  host14('claude', 'Claude Desktop', 'overseas', 'native'),
  host14('cursor', 'Cursor', 'overseas', 'native'),
  host14('vscode', 'Visual Studio Code', 'overseas', 'native'),
  host14('agy', 'Antigravity (AGY)', 'overseas', 'native'),
  host14('claude-code', 'Claude Code', 'overseas', 'fallback'),
  host14('codex', 'OpenAI Codex CLI', 'overseas', 'fallback', 'toml'),
  host14('windsurf', 'Windsurf', 'overseas', 'fallback'),
  host14('zed', 'Zed', 'overseas', 'fallback'),
  host14('opencode', 'OpenCode', 'overseas', 'fallback'),
  host14('dsh', 'DSH (Web Profile Only)', 'domestic', 'bridge'),
  host14('workbuddy', 'WorkBuddy', 'domestic', 'bridge'),
  host14('qwenwork', 'QwenWork', 'domestic', 'fallback'),
  host14('doubao', 'Doubao (Manual Form)', 'domestic', 'fallback', 'form'),
  host14('qoder', 'Qoder', 'domestic', 'fallback'),
]

const DOUBAO_PLAN: ConnectPlanDTO = {
  host: 'doubao',
  name: 'Doubao (Manual Form)',
  category: 'domestic',
  format: 'form',
  transport: 'manual',
  config_path_hint: 'Doubao Web/App -> MCP & Skill Import Form',
  dry_run: true,
  manual_only: true,
  exists: false,
  preview: '',
  print_form_fields: [
    { key: 'server_name', label: 'Server Name', value: 'weft', required: true },
    { key: 'endpoint_url', label: 'Endpoint URL', value: 'http://127.0.0.1:18990/api/v1/mcp', required: true },
    { key: 'protocol', label: 'UI Protocol', value: 'yeisme.mcp-app.v1', required: false },
  ],
}

const APP: MCPAppDescriptorDTO = {
  id: 'library-picker',
  uri: 'ui://weft/library-picker',
  uriTemplate: 'ui://weft/library-picker',
  name: 'Weft Visual Library Picker',
  description: 'Picker',
  mimeType: 'text/html;profile=mcp-app',
}

const guide = (slug: string, name: string, category: string, tags: string[]): StyleGuideDTO => ({
  slug,
  name,
  category,
  summary: `${name} summary.`,
  tags,
  source: 'builtin',
  content_md: `# ${name}`,
  palette_hint: ['#FAF9F6', '#161513', '#A8482A'],
})
const GUIDES = [
  guide('swiss-editorial', 'Swiss Editorial Grid', 'editorial', ['swiss']),
  guide('terminal-devtool', 'Terminal Devtool', 'developer-tool', ['terminal', 'cli']),
]

const PLUGIN: PluginInfoDTO = {
  id: 'cjk-linter',
  slug: 'cjk-linter',
  name: 'CJK Punctuation Linter',
  version: '0.2.0',
  interop_schema: 'yeisme.plugin-interop.v1',
  capabilities: ['linter', 'enricher'],
  permissions: ['vault:read'],
  runtime: 'stdio-jsonrpc',
  enabled: false,
  env_allowlist: ['CJK_LINT_LEVEL'],
  source: 'plugins/cjk-linter/weft-plugin.json',
  valid: true,
}

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

function postFromFrame(source: Window | null, data: unknown) {
  const ev = new MessageEvent('message', { data })
  Object.defineProperty(ev, 'source', { value: source })
  act(() => {
    window.dispatchEvent(ev)
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setStudioLocale('en')
  useUIStore.getState().clearToasts()
  vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  vi.mocked(api.listConnectHosts).mockResolvedValue({ hosts: HOSTS, total: HOSTS.length })
  vi.mocked(api.previewConnectHost).mockImplementation(async (hostId) =>
    hostId === 'doubao'
      ? DOUBAO_PLAN
      : { ...DOUBAO_PLAN, host: hostId, format: 'json', transport: 'stdio', manual_only: false, print_form_fields: undefined, preview: '{ "mcpServers": {} }', config_path_hint: `~/.${hostId}/mcp.json` },
  )
  vi.mocked(api.listMcpApps).mockResolvedValue({ apps: [APP], total: 1 })
  vi.mocked(api.listPlugins).mockResolvedValue({ plugins: [PLUGIN], packs: [], style_guides: GUIDES })
  vi.mocked(api.listPacks).mockResolvedValue({ packs: [], templates: [], token_sets: [], style_guides: GUIDES })
  vi.mocked(api.togglePlugin).mockImplementation(async (id, enabled) => ({ plugin: { ...PLUGIN, id, enabled } }))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setStudioLocale('zh-CN')
})

describe('Host connect switchboard', () => {
  it('groups the 14 hosts into native, bridged and text-fallback bays that follow the region filter', async () => {
    wrap(<HostConnectPanel />)
    await screen.findByTestId('connect-bay-native')
    expect(within(screen.getByTestId('connect-bay-native')).getAllByRole('button')).toHaveLength(4)
    expect(within(screen.getByTestId('connect-bay-bridge')).getAllByRole('button')).toHaveLength(2)
    expect(within(screen.getByTestId('connect-bay-fallback')).getAllByRole('button')).toHaveLength(8)
    expect(screen.getByTestId('connect-host-claude')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('connect-detail')).toHaveTextContent('Run a host check to confirm the protocol and version.')

    fireEvent.click(screen.getByTestId('connect-filter-domestic'))
    expect(screen.queryByTestId('connect-bay-native')).toBeNull()
    expect(within(screen.getByTestId('connect-bay-fallback')).getAllByRole('button')).toHaveLength(3)
    // With no explicit pick the bench follows the first key of the first bay.
    await waitFor(() => expect(screen.getByTestId('connect-host-dsh')).toHaveAttribute('aria-pressed', 'true'))
  })

  it('ticks off each Doubao field as it is copied and seals the DSH web profile', async () => {
    wrap(<HostConnectPanel />)
    fireEvent.click(await screen.findByTestId('connect-host-doubao'))
    const sheet = await screen.findByTestId('connect-form-sheet')
    expect(within(sheet).getByTestId('connect-form-progress')).toHaveTextContent('0 of 3 copied')
    fireEvent.click(within(sheet).getByTestId('connect-form-copy-server_name'))
    fireEvent.click(within(sheet).getByTestId('connect-form-copy-endpoint_url'))
    await waitFor(() => expect(within(sheet).getByTestId('connect-form-progress')).toHaveTextContent('2 of 3 copied'))
    expect(within(sheet).getByTestId('connect-form-field-server_name')).toHaveAttribute('data-copied', 'true')
    expect(within(sheet).getByTestId('connect-form-field-protocol')).toHaveAttribute('data-copied', 'false')
    fireEvent.click(within(sheet).getByTestId('connect-form-copy-protocol'))
    await waitFor(() => expect(sheet).toHaveTextContent('Every field is copied.'))

    fireEvent.click(screen.getByTestId('connect-host-dsh'))
    await screen.findByTestId('connect-dsh-safeguard')
    expect(screen.getByTestId('connect-dsh-profile-web')).toHaveTextContent('web (writes)')
    for (const p of ['acp', 'console', 'headless']) {
      expect(screen.getByTestId(`connect-dsh-profile-${p}`)).toHaveTextContent(`${p} (never touched)`)
    }
  })
})

describe('MCP Apps bridge wire', () => {
  it('filters the wire by channel and runs forged probes through the same verifier', async () => {
    wrap(<McpAppsSandboxStage />)
    const iframe = (await screen.findByTestId('mcp-app-iframe')) as HTMLIFrameElement
    const frame = (method: string, extra: Record<string, unknown> = {}) => ({
      jsonrpc: '2.0',
      id: `weft-${method}`,
      method,
      params: { uri: APP.uri, capability_nonce: 'nonce-a', ...extra },
    })
    // The swapped-nonce probe only means something once the app has pinned a nonce.
    expect(screen.getByTestId('mcp-bridge-probe-nonce')).toBeDisabled()
    postFromFrame(iframe.contentWindow, frame('ui/report-ready'))
    postFromFrame(iframe.contentWindow, frame('ui/update-model-context', { state: 'ready' }))
    expect(screen.getByTestId('mcp-bridge-probe-nonce')).not.toBeDisabled()

    const meter = screen.getByTestId('mcp-bridge-allow-ui/update-model-context')
    fireEvent.click(meter)
    expect(meter).toHaveAttribute('aria-pressed', 'true')
    const inspector = screen.getByTestId('mcp-bridge-inspector')
    expect(within(inspector).getAllByTestId(/^mcp-bridge-frame-/)).toHaveLength(1)
    expect(inspector).toHaveTextContent('Showing ui/update-model-context only')
    fireEvent.click(within(inspector).getByRole('button', { name: 'Show all' }))
    expect(within(inspector).getAllByTestId(/^mcp-bridge-frame-/)).toHaveLength(2)

    const reasons: Record<string, string> = {
      method: 'method not on the allowlist',
      nonce: 'capability nonce changed',
      uri: 'frame names another app',
      size: 'over the 64 KB cap',
    }
    for (const kind of Object.keys(reasons)) fireEvent.click(screen.getByTestId(`mcp-bridge-probe-${kind}`))
    expect(screen.getByTestId('mcp-bridge-count')).toHaveTextContent('6 frames')
    const rows = within(inspector).getAllByTestId(/^mcp-bridge-frame-/)
    // Newest first: the four probes, all blocked and tagged, then the two real frames.
    expect(rows.slice(0, 4).every((r) => r.textContent?.includes('probe') && r.textContent.includes('Blocked'))).toBe(true)
    for (const [i, kind] of ['size', 'uri', 'nonce', 'method'].entries()) {
      fireEvent.click(within(rows[i]).getByRole('button'))
      expect(rows[i]).toHaveTextContent(reasons[kind])
    }
    // Probes never count as verified traffic.
    expect(screen.getByTestId('mcp-bridge-allow-ui/message')).toHaveTextContent('0')
  })
})

describe('Extensions: cartridges and specimens', () => {
  it('lights the declared capability slots, and only those, once a cartridge is switched on', async () => {
    wrap(<PluginsPacksPanel />)
    const row = await screen.findByTestId('plugin-row-cjk-linter')
    const lit = () => [...row.querySelectorAll('[data-on="true"]')].map((el) => el.textContent?.trim())
    expect(lit()).toEqual(['enricher', 'linter'])
    expect(row).toHaveTextContent('vault:read')
    expect(row).toHaveTextContent('Off')
    fireEvent.click(screen.getByTestId('plugin-toggle-cjk-linter'))
    await waitFor(() => expect(screen.getByTestId('plugin-row-cjk-linter')).toHaveAttribute('data-enabled', 'true'))
    expect(screen.getByTestId('plugin-row-cjk-linter').querySelectorAll('[data-on="true"]')).toHaveLength(2)
  })

  it('keeps a spare slot with the manifest template after the last cartridge', async () => {
    wrap(<PluginsPacksPanel />)
    const spare = await screen.findByTestId('plugins-spare-slot')
    expect(screen.queryByTestId('plugins-empty')).toBeNull()
    fireEvent.click(within(spare).getByTestId('plugins-copy-manifest'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith(expect.stringContaining('"interop_schema"')))
  })

  it('prints each guide in its own motif and opens a specimen dialog whose chips copy their hex', async () => {
    wrap(<PluginsPacksPanel />)
    const swiss = await screen.findByTestId('style-guide-swiss-editorial')
    expect(within(swiss).getByRole('img', { name: 'Swiss Editorial Grid specimen' })).toHaveAttribute('data-motif', 'grid')
    expect(within(screen.getByTestId('style-guide-terminal-devtool')).getByRole('img', { name: 'Terminal Devtool specimen' })).toHaveAttribute(
      'data-motif',
      'terminal',
    )

    fireEvent.click(screen.getByTestId('style-guide-preview-swiss-editorial'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByTestId('style-guide-sheet-swiss-editorial')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Copy #FAF9F6' })).toHaveTextContent('Ground')
    expect(within(dialog).getByRole('button', { name: 'Copy #161513' })).toHaveTextContent('Ink')
    fireEvent.click(within(dialog).getByTestId('style-guide-chip-2'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith('#A8482A'))
    expect(useUIStore.getState().toasts.some((t) => t.title === '#A8482A copied')).toBe(true)
  })
})

describe('v3 specimen & switchboard models', () => {
  it('grades contrast and never rounds a ratio up past a threshold', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5)
    expect(contrastRatio('#000', 'red')).toBeNull()
    expect([7, 4.5, 3, 2.99].map(wcagGrade)).toEqual(['AAA', 'AA', 'AA-large', 'fail'])
    expect(formatRatio(4.49)).toBe('4.4:1')
  })

  it('assigns palette roles: the middle hint is ink only when it reads on the ground', () => {
    expect(specimenPalette(['#FAF9F6', '#161513', '#A8482A'])).toMatchObject({ ground: '#FAF9F6', ink: '#161513', accent: '#A8482A', inkDerived: false })
    const slate = specimenPalette(['#0E1015', '#161922', '#8FA9F2'])
    expect(slate).toMatchObject({ surface: '#161922', accent: '#8FA9F2', inkDerived: true })
    expect(slate?.ink).toContain('white')
    expect(specimenPalette(['red', 'nope'])).toBeNull()
  })

  it('picks a motif for built-ins by slug and for pack guides by their words', () => {
    expect(specimenRecipe({ slug: 'brutalist-mono', category: 'x', tags: [] })).toEqual({ motif: 'brutal', face: 'mono' })
    expect(specimenRecipe({ slug: 'my-pack', category: 'fintech', tags: [] }).motif).toBe('ledger')
    expect(specimenRecipe({ slug: 'my-pack', category: 'misc', tags: ['CJK'] }).motif).toBe('cjk')
    expect(specimenRecipe({ slug: 'my-pack', category: 'misc', tags: [] })).toEqual({ motif: 'plain', face: 'sans' })
  })

  it('parses DTCG like the importer: inherited $type, resolved aliases, safe on cycles', () => {
    const p = previewDtcgTokens(DTCG_SAMPLE)
    expect(p.total).toBe(12)
    expect(p.byType).toEqual([
      { type: 'color', count: 8 },
      { type: 'dimension', count: 2 },
      { type: 'fontFamily', count: 2 },
    ])
    expect(p.colors.find((c) => c.path === 'color.focus')?.hex).toBe('#B55233')
    expect(previewDtcgTokens({ brand: { $type: 'color', a: { $value: '#111' } } }).colors).toEqual([{ path: 'brand.a', hex: '#111' }])
    expect(previewDtcgTokens({ a: { $type: 'color', $value: '{b}' }, b: { $type: 'color', $value: '{a}' } }).colors).toEqual([])
  })

  it('sniffs HTML colours by frequency and pulls tokens out of patch lines', () => {
    expect(sniffHtmlColors('a{color:#d9a441} b{color:#0F1115} c{border-color:#D9A441}')).toEqual(['#D9A441', '#0F1115'])
    expect(patchTokens('linear-gradient(#7c3aed, #db2777); background: var(--ds-surface); color: var(--ds-surface)')).toEqual([
      { kind: 'color', value: '#7c3aed' },
      { kind: 'color', value: '#db2777' },
      { kind: 'var', value: '--ds-surface' },
    ])
  })

  it('leads the gallery with just enough double-width specimens to end on a full row', () => {
    for (let n = 2; n <= 24; n += 1) expect((n + leadSpecimenCount(n)) % 4, `${n} cards`).toBe(0)
    expect([0, 1, 10, 12].map((n) => leadSpecimenCount(n))).toEqual([0, 0, 2, 0])
  })

  it('splits the matrix into bays and a config path into folder and file', () => {
    expect(groupHostsByTier(HOSTS).map((b) => `${b.tier}:${b.hosts.length}`)).toEqual(['native:4', 'bridge:2', 'fallback:8'])
    const odd = { ...HOSTS[0], ui_support: 'unknown' as ConnectHostSpecDTO['ui_support'] }
    expect(groupHostsByTier([odd]).map((b) => b.tier)).toEqual(['fallback'])
    expect(splitConfigPath('~/.cursor/mcp.json')).toEqual({ dir: '~/.cursor/', file: 'mcp.json' })
    expect(splitConfigPath('mcp.json')).toEqual({ dir: '', file: 'mcp.json' })
  })
})
