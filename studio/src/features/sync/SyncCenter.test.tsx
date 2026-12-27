import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OAuthKind } from '../../api/endpoints/auth'
import { SettingsRail } from '../../app/rail/SettingsRail'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { SettingsPage } from '../settings/SettingsPage'

const local = { id: 'alice', display_name: 'Alice', auth_kind: 'local' }
const otherLocal = { id: 'lin', display_name: 'Lin', auth_kind: 'local' }
const signedIn = { id: 'ada', display_name: 'Ada', auth_kind: 'github' }
const workspace = { id: 'home', name: 'Home' }
const runtime = {
  mode: 'embedded',
  device_id: 'dev-book',
  device_name: 'Notebook',
  last_hlc: '001-book',
  open_conflicts: 1,
  lan_port: 18999,
  lan_sync_enabled: false,
  sync_hub_url: '',
}
const peer = {
  id: 'p1',
  device_id: 'dev-nas',
  name: 'NAS',
  mode: 'lan_peer',
  state: 'paired',
  endpoint_url: 'http://nas.test:18990',
}
const conflict = {
  id: 'c1',
  entity_id: 'asset1',
  entity_kind: 'asset',
  entity_title: 'Cover',
  field_names: ['note'],
  local_hlc: '001-book',
  remote_hlc: '002-nas',
  remote_device_name: 'NAS',
  status: 'open',
  local_snapshot: { note: 'first\nmine\nlast' },
  remote_snapshot: { note: 'first\ntheirs\nextra\nlast' },
}
const endpoint = '/api/v1'
type Handler = (url: string, method: string, body: Record<string, unknown>) => unknown

function mount(handler?: Handler) {
  const configs = (['github', 'google', 'feishu', 'oidc'] as OAuthKind[]).map((provider) => ({
    provider,
    enabled: true,
    has_secret: true,
    client_id: 'client',
    redirect_uri: '',
    issuer_url: '',
  }))
  const calls: Array<{ path: string; method: string; body: Record<string, unknown> }> = []
  let user = signedIn
  let ws = workspace
  let open = true
  let paired = true
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input).replace(endpoint, '')
    const method = init?.method ?? 'GET'
    const body = JSON.parse(String(init?.body ?? '{}'))
    calls.push({ path, method, body })
    const custom = handler?.(path, method, body)
    if (custom instanceof Response) return custom
    if (custom !== undefined) return Response.json(custom)
    if (path === '/auth/me')
      return Response.json({
        user,
        workspace: ws,
        users: [local, signedIn, otherLocal],
        workspaces: [workspace, { id: 'desk', name: 'Desk' }],
      })
    if (path === '/auth/oauth/providers') return Response.json({ providers: configs })
    if (path === '/auth/users/switch') {
      user = otherLocal
      return Response.json({ user, workspace: ws })
    }
    if (path === '/auth/logout') {
      user = local
      return Response.json({ user, ok: true })
    }
    if (path === '/auth/workspaces/switch') {
      ws = { id: 'desk', name: 'Desk' }
      return Response.json({ workspace: ws })
    }
    if (path === '/auth/users') return Response.json({ user: local })
    if (path === '/auth/workspaces') return Response.json({ workspace })
    if (path === '/runtime/info') return Response.json({ ...runtime, open_conflicts: Number(open) })
    if (path === '/runtime/sync-config') return Response.json({ ...runtime, ...body })
    if (path === '/sync/peers' && method === 'GET')
      return Response.json({
        peers: paired ? [peer] : [],
        lan_discovered: [
          { device_id: 'dev2', device_name: 'Studio mini', endpoint_url: 'http://mini.test' },
        ],
      })
    if (path === '/sync/pairing:create')
      return Response.json({
        pair_code: '012345',
        endpoint_url: 'http://book.test:18990',
        expires_at: new Date(Date.now() + 299000).toISOString(),
      })
    if (path === '/sync/pairing:claim' || (path === '/sync/peers' && method === 'POST'))
      return Response.json({ peer })
    if (path === '/sync/peers/p1:sync')
      return Response.json({ peer, pushed: 2, pulled: 3, auto_merged: 1, conflicts_created: 0 })
    if (path === '/sync/peers/p1' && method === 'DELETE') {
      paired = false
      return Response.json({ deleted: true, id: 'p1' })
    }
    if (path === '/sync/conflicts?status=open')
      return Response.json({ conflicts: open ? [conflict] : [], open_count: Number(open) })
    if (path === '/sync/conflicts/c1:resolve') {
      open = false
      return Response.json({ conflict })
    }
    if (path === '/companion/clients' && method === 'GET') {
      return Response.json({ items: [] })
    }
    throw new Error('Unexpected request ' + method + ' ' + path)
  })
  render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <MemoryRouter initialEntries={['/settings/account']}><SettingsRail /><SettingsPage /></MemoryRouter>
    </QueryClientProvider>,
  )
  return calls
}

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({
    daemonReadonly: false,
    authLocked: false,
    toasts: [],
    authModal: { open: false, tab: 'login' },
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('Account & Sync', () => {
  it('has its parts in the side bar and configures OIDC without echoing or overwriting a stored secret', async () => {
    const authURL =
      'https://id.test/authorize?state=s1&code_challenge=test&code_challenge_method=S256'
    const calls = mount((path, method, body) => {
      if (method === 'PUT' && path === '/auth/oauth/providers/oidc')
        return { provider: { ...body, has_secret: true } }
      if (path === '/auth/oauth/oidc:start')
        return {
          provider: 'oidc',
          authorize_url: authURL,
          state: 's1',
          code_challenge_method: 'S256',
        }
    })
    for (const part of ['Account', 'Devices & sync', 'Running & diagnostics']) expect(button(part)).toBeVisible()
    expect(await screen.findByRole('button', { name: /^Sync conflicts\s*1$/ })).toBeVisible()
    for (const name of ['GitHub', 'Google', 'Feishu', 'Generic OIDC'])
      expect(await screen.findByRole('region', { name })).toBeVisible()
    const oidc = within(screen.getByRole('region', { name: 'Generic OIDC' }))
    fireEvent.click(oidc.getByText('Configure'))
    const secret = oidc.getByLabelText('Client secret')
    expect(secret).toHaveAttribute('type', 'password')
    expect(secret).toHaveValue('')
    expect(secret).toHaveAttribute('placeholder', 'Saved in the 0600 credential store')
    fireEvent.change(oidc.getByLabelText('Client ID'), { target: { value: 'weft-client' } })
    fireEvent.change(oidc.getByLabelText('Issuer URL'), { target: { value: 'https://id.test' } })
    fireEvent.change(oidc.getByLabelText('Redirect URI'), {
      target: { value: 'https://app.test/callback' },
    })
    const save = oidc.getByRole('button', { name: 'Save' })
    fireEvent.click(save)
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/auth/oauth/providers/oidc',
        method: 'PUT',
        body: {
          client_id: 'weft-client',
          issuer_url: 'https://id.test',
          redirect_uri: 'https://app.test/callback',
          enabled: true,
        },
      }),
    )
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.change(secret, { target: { value: 'new-test-value' } })
    fireEvent.click(save)
    await waitFor(() => expect(secret).toHaveValue(''))
    expect(calls.filter((c) => c.method === 'PUT').at(-1)?.body.client_secret).toBe(
      'new-test-value',
    )
    await waitFor(() =>
      expect(oidc.getByRole('button', { name: 'Sign in with OAuth' })).toBeEnabled(),
    )
    fireEvent.click(oidc.getByRole('button', { name: 'Sign in with OAuth' }))
    expect(await oidc.findByRole('link', { name: 'Continue to Generic OIDC' })).toHaveAttribute(
      'href',
      authURL,
    )
  })

  it('creates local profiles and workspaces, switches the active context and signs out', async () => {
    const calls = mount()
    const form = (await screen.findByLabelText('New profile name')).closest('form')!
    fireEvent.change(screen.getByLabelText('New profile name'), { target: { value: 'Lin' } })
    fireEvent.submit(form)
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/auth/users' && c.body.display_name === 'Lin')).toBe(
        true,
      ),
    )
    fireEvent.change(screen.getByLabelText('New workspace name'), { target: { value: 'Print' } })
    fireEvent.submit(screen.getByLabelText('New workspace name').closest('form')!)
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/auth/workspaces' && c.body.name === 'Print')).toBe(
        true,
      ),
    )
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Current workspace' })).toBeEnabled(),
    )
    fireEvent.click(screen.getByRole('combobox', { name: 'Current workspace' }))
    fireEvent.click(screen.getByRole('option', { name: 'Desk' }))
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Current workspace' })).toHaveTextContent('Desk'),
    )
    expect(await screen.findByText('Signed in with GitHub')).toBeVisible()
    fireEvent.click(button('Sign out'))
    expect(await screen.findByText('Local profile')).toBeVisible()
    fireEvent.click(screen.getByRole('combobox', { name: 'Active user' }))
    expect(screen.queryByRole('option', { name: 'Ada' })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: 'Lin' }))
    expect(await screen.findByRole('heading', { name: 'Lin' })).toBeVisible()
    expect(calls).toEqual(
      expect.arrayContaining([
        { path: '/auth/workspaces/switch', method: 'POST', body: { workspace_id: 'desk' } },
        { path: '/auth/users/switch', method: 'POST', body: { user_id: 'lin' } },
      ]),
    )
  })


  it('saves LAN settings and pairs using the returned code, expiry and discovered endpoint', async () => {
    const calls = mount()
    fireEvent.click(button('Devices & sync'))
    const name = await screen.findByLabelText('Device name')
    expect(screen.getByText('dev-book')).toBeVisible()
    expect(screen.getByText('001-book')).toBeVisible()
    expect(screen.getByLabelText('LAN port')).toHaveValue(18999)
    fireEvent.change(name, { target: { value: 'Air' } })
    fireEvent.click(screen.getByLabelText('LAN sync'))
    fireEvent.click(button('Save'))
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/runtime/sync-config',
        method: 'PUT',
        body: { device_name: 'Air', lan_sync_enabled: true, lan_port: 18999 },
      }),
    )
    fireEvent.click(button('Generate 6-digit code'))
    expect(await screen.findByText('012345')).toBeVisible()
    expect(screen.getByText(/Expires in 4:\d\d · http:\/\/book.test:18990/)).toBeVisible()
    fireEvent.click(button('Studio mini'))
    expect(screen.getByLabelText('Peer address')).toHaveValue('http://mini.test')
    expect(button('Pair now')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('6-digit pairing code'), { target: { value: '001234' } })
    fireEvent.click(button('Pair now'))
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/sync/pairing:claim',
        method: 'POST',
        body: { endpoint_url: 'http://mini.test', pair_code: '001234' },
      }),
    )
  })


  it('registers the headless hub using the identity from its pairing handshake', async () => {
    const calls = mount()
    fireEvent.click(button('Devices & sync'))
    fireEvent.change(await screen.findByLabelText('Headless hub URL'), {
      target: { value: peer.endpoint_url },
    })
    fireEvent.change(screen.getByLabelText('Hub pairing code'), { target: { value: '012345' } })
    fireEvent.click(button('Connect hub'))
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST')).toEqual([
        {
          path: '/sync/pairing:claim',
          method: 'POST',
          body: { endpoint_url: peer.endpoint_url, pair_code: '012345' },
        },
        {
          path: '/sync/peers',
          method: 'POST',
          body: {
            device_id: peer.device_id,
            name: peer.name,
            endpoint_url: peer.endpoint_url,
            mode: 'headless_hub',
          },
        },
      ]),
    )
  })

  it('reports sync counts from the server and refreshes the peer list after revocation', async () => {
    const calls = mount()
    fireEvent.click(button('Devices & sync'))
    fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
    await waitFor(() =>
      expect(useUIStore.getState().toasts.at(-1)?.title).toBe(
        'Pushed 2 · Pulled 3 · Auto-merged 1 · New conflicts 0',
      ),
    )
    fireEvent.click(button('Unpair & revoke'))
    expect(await screen.findByText('No paired devices yet.')).toBeVisible()
    expect(calls).toContainEqual({ path: '/sync/peers/p1', method: 'DELETE', body: {} })
  })

  it.each([
    ['Keep local', 'keep_local'],
    ['Use remote', 'keep_remote'],
    ['Keep both copies', 'keep_both'],
    ['Edit and save merge', 'manual_merge'],
  ])('compares aligned lines and resolves using %s', async (label, strategy) => {
    const calls = mount()
    fireEvent.click(button(/^Sync conflicts/))
    fireEvent.click(await screen.findByRole('button', { name: /Cover/ }))
    const diff = within(screen.getByRole('region', { name: 'Compare versions' }))
    expect(diff.getByText('Local version')).toBeVisible()
    expect(diff.getByText('Remote version')).toBeVisible()
    expect(diff.getByText('NAS · 002-nas')).toBeVisible()
    expect(diff.getByText('mine').parentElement).toHaveTextContent('theirs')
    expect(diff.getAllByText('last')[0].parentElement).toHaveTextContent('lastlast')
    fireEvent.click(diff.getByRole('button', { name: label }))
    if (strategy === 'manual_merge') {
      const draft = screen.getByRole('textbox', { name: 'Merged fields (JSON)' })
      fireEvent.change(draft, { target: { value: '[]' } })
      fireEvent.click(button(label))
      expect(screen.getByRole('alert')).toHaveTextContent('valid JSON object')
      expect(calls.some((c) => c.path.endsWith(':resolve'))).toBe(false)
      fireEvent.change(draft, { target: { value: '{"note":"both"}' } })
      fireEvent.click(button(label))
    }
    expect(await screen.findByText('No open conflicts.')).toBeVisible()
    expect(calls).toContainEqual({
      path: '/sync/conflicts/c1:resolve',
      method: 'POST',
      body: { strategy, ...(strategy === 'manual_merge' && { merged_fields: { note: 'both' } }) },
    })
    expect(useUIStore.getState().toasts.at(-1)?.title).toContain('Cover')
  })

  it('shows active runtime, saves the hub, probes without local credentials, and copies both launch commands', async () => {
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue()
    const calls = mount((path) => (path.includes('nas.test') ? { ok: true, api: 1 } : undefined))
    fireEvent.click(button('Running & diagnostics'))
    expect(await screen.findByText('Currently running')).toBeVisible()
    const embedded = within(screen.getByRole('region', { name: 'Embedded backend' }))
    expect(embedded.getByText('Currently running')).toBeVisible()
    expect(screen.getByRole('region', { name: 'Independent headless service' })).toBeVisible()
    fireEvent.change(screen.getByLabelText('Headless hub URL'), {
      target: { value: 'http://nas.test:18990' },
    })
    fireEvent.click(button('Test connection'))
    expect(await screen.findByText('Weft API v1 is reachable.')).toBeVisible()
    expect(fetch).toHaveBeenCalledWith(
      new URL('http://nas.test:18990/api/v1/health'),
      expect.objectContaining({ credentials: 'omit' }),
    )
    fireEvent.click(button('Save'))
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/runtime/sync-config',
        method: 'PUT',
        body: { sync_hub_url: 'http://nas.test:18990' },
      }),
    )
    for (const cmd of [
      'weft serve --headless --bind 0.0.0.0:18990',
      'docker compose -f deploy/docker/docker-compose.headless.yml up -d',
    ]) {
      fireEvent.click(button('Copy ' + cmd))
      await waitFor(() => expect(copy).toHaveBeenCalledWith(cmd))
    }
  })

  it('reports a desktop adapter without target switching and leaves hub configuration available', async () => {
    vi.spyOn(host, 'kind', 'get').mockReturnValue('mygo')
    mount()
    fireEvent.click(button('Running & diagnostics'))
    expect(
      await screen.findByText('This desktop build does not expose backend switching.'),
    ).toBeVisible()
    expect(screen.getByLabelText('Headless hub URL')).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Switch to remote service' })).toBeNull()
  })

  it('preserves local state when the native target switch fails', async () => {
    vi.spyOn(host, 'kind', 'get').mockReturnValue('mygo')
    const switchTarget = vi.fn().mockRejectedValue(new Error('Target unavailable'))
    Object.defineProperty(host, 'setServerTarget', { value: switchTarget, configurable: true })
    try {
      mount()
      fireEvent.click(button('Running & diagnostics'))
      const url = await screen.findByLabelText('Headless hub URL')
      expect(button('Switch to remote service')).toBeDisabled()
      fireEvent.change(url, { target: { value: 'https://nas.test' } })
      fireEvent.click(button('Switch to remote service'))
      await waitFor(() =>
        expect(switchTarget).toHaveBeenCalledWith('headless', 'https://nas.test', 'nas.test', ''),
      )
      await waitFor(() =>
        expect(useUIStore.getState().toasts.at(-1)?.title).toBe(
          'That action could not be completed. Please try again.',
        ),
      )
      expect(
        within(screen.getByRole('region', { name: 'Embedded backend' })).getByText(
          'Currently running',
        ),
      ).toBeVisible()
    } finally {
      Reflect.deleteProperty(host, 'setServerTarget')
    }
  })

  it('replaces an expired pairing offer with a regeneration prompt', async () => {
    mount((path) =>
      path === '/sync/pairing:create'
        ? {
            pair_code: '012345',
            endpoint_url: 'http://book.test',
            expires_at: '2000-01-01T00:00:00Z',
          }
        : undefined,
    )
    fireEvent.click(button('Devices & sync'))
    fireEvent.click(await screen.findByRole('button', { name: 'Generate 6-digit code' }))
    expect(await screen.findByText('Code expired. Generate a new one to pair.')).toBeVisible()
    expect(screen.queryByText('012345')).toBeNull()
  })

  it('keeps failed conflict loads distinct from an empty conflict list', async () => {
    mount((path) =>
      path.startsWith('/sync/conflicts?')
        ? Response.json({ error: { message: 'Vault unavailable' } }, { status: 503 })
        : undefined,
    )
    fireEvent.click(button(/^Sync conflicts/))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sync data is unavailable. Retry to load it again.',
    )
    expect(screen.queryByText('No open conflicts.')).toBeNull()
  })

  it('uses a single-column hairline OAuth list and scopes diagnostics strictly to the runtime tab', async () => {
    mount((path) => (path === '/health' ? { ok: true } : undefined))

    // Account tab: identity summary has hairline bottom divider (no nested well banner),
    // OAuth providers live in one hairline-divided single-column container, and diagnostics stay absent.
    const identitySummary = await screen.findByTestId('sync-identity-summary')
    expect(identitySummary.className).toContain('border-b')
    expect(identitySummary.className).not.toContain('bg-[var(--bg-well)]')

    const providerList = await screen.findByTestId('sync-oauth-provider-list')
    expect(providerList.className).toContain('divide-y')
    expect(providerList.className).not.toContain('sm:grid-cols-2')
    expect(screen.queryByTestId('sync-diagnostics-panel')).toBeNull()

    // Expanding Configure reveals a flat inline hairline form (no nested rounded bordered box)
    fireEvent.click(screen.getByTestId('oauth-configure-github'))
    const form = screen.getByTestId('oauth-form-github')
    expect(form.className).toContain('border-t')
    expect(form.className).not.toContain('rounded-[var(--radius-control')

    // Devices & Conflicts tabs also stay free of diagnostics clutter
    fireEvent.click(button('Devices & sync'))
    expect(await screen.findByLabelText('Device name')).toBeVisible()
    expect(screen.queryByTestId('sync-diagnostics-panel')).toBeNull()

    fireEvent.click(button(/^Sync conflicts/))
    expect(await screen.findByRole('button', { name: /Cover/ })).toBeVisible()
    expect(screen.queryByTestId('sync-diagnostics-panel')).toBeNull()

    // Runtime tab hosts LocalCacheDiagnosticsPanel as a flat typographic ledger with all test hooks
    fireEvent.click(button('Running & diagnostics'))
    const diag = await screen.findByTestId('sync-diagnostics-panel')
    expect(diag).toBeVisible()
    expect(screen.getByTestId('diag-query-count')).toBeVisible()
    expect(screen.getByTestId('diag-refresh-btn')).toBeVisible()
    expect(screen.getByTestId('diag-clear-media-btn')).toBeVisible()
    expect(diag.querySelectorAll('.bg-\\[var\\(--bg-well\\)\\]').length).toBe(0)

    fireEvent.click(screen.getByTestId('diag-ping-btn'))
    await waitFor(() => expect(screen.getByTestId('diag-ping-result').textContent).toContain('OK'))
  })
})
