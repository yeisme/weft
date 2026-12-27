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
    const row = within(screen.getByRole('region', { name: 'Generic OIDC' }))
    fireEvent.click(row.getByText('Configure'))
    const oidc = within(screen.getByRole('dialog', { name: 'Generic OIDC' }))
    const secret = oidc.getByLabelText('Client secret')
    expect(secret).toHaveAttribute('type', 'password')
    expect(secret).toHaveValue('')
    expect(secret).toHaveAttribute('placeholder', 'Saved. Leave empty to keep it.')
    fireEvent.change(oidc.getByLabelText('Client ID'), { target: { value: 'weft-client' } })
    fireEvent.change(oidc.getByLabelText('Issuer address'), { target: { value: 'https://id.test' } })
    fireEvent.change(oidc.getByLabelText('Callback address'), {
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
    fireEvent.click(oidc.getByRole('button', { name: 'Close modal' }))
    await waitFor(() => expect(row.getByRole('button', { name: 'Sign in' })).toBeEnabled())
    fireEvent.click(row.getByRole('button', { name: 'Sign in' }))
    expect(await row.findByRole('link', { name: 'Continue to Generic OIDC' })).toHaveAttribute(
      'href',
      authURL,
    )
  })

  it('creates local profiles and workspaces, switches the active context and signs out', async () => {
    const calls = mount()
    const name = (what: string, value: string) => {
      fireEvent.click(button(what))
      const dialog = within(screen.getByRole('dialog', { name: what }))
      fireEvent.change(dialog.getByLabelText(what), { target: { value } })
      fireEvent.click(dialog.getByRole('button', { name: 'Create' }))
    }
    await screen.findByRole('button', { name: 'New profile' })
    name('New profile', 'Lin')
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/auth/users' && c.body.display_name === 'Lin')).toBe(
        true,
      ),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    name('New workspace', 'Print')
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

  it('offers what was collected before signing in to the account, and only then', async () => {
    let waiting = true
    const calls = mount((path, method) => {
      if (path === '/auth/me') return { user: signedIn, workspace, users: [local, signedIn], workspaces: [workspace], has_unclaimed_local: waiting }
      if (path === '/auth/claim-local' && method === 'POST') { waiting = false; return { claim: { migrated_workspaces: 1, migrated_devices: 1, migrated_oplog: 4 } } }
    })
    fireEvent.click(await screen.findByTestId('claim-local-btn'))
    await waitFor(() => expect(calls.some((c) => c.path === '/auth/claim-local')).toBe(true))
    await waitFor(() => expect(screen.queryByTestId('claim-local-btn')).toBeNull())
  })

  it('saves LAN settings and pairs using the returned code, expiry and discovered endpoint', async () => {
    const calls = mount()
    fireEvent.click(button('Devices & sync'))
    const name = await screen.findByLabelText('Device name')
    expect(screen.getByText('dev-book')).toBeVisible()
    expect(screen.getByText('001-book')).toBeVisible()
    expect(screen.getByLabelText('Port')).toHaveValue(18999)
    // Each of them is saved as soon as it is left.
    const saved = (body: object) => waitFor(() => expect(calls).toContainEqual({ path: '/runtime/sync-config', method: 'PUT', body }))
    fireEvent.change(name, { target: { value: 'Air' } })
    fireEvent.blur(name)
    await saved({ device_name: 'Air' })
    const lan = screen.getByRole('switch', { name: 'Sync on the local network' })
    await waitFor(() => expect(lan).toBeEnabled())
    fireEvent.click(lan)
    await saved({ lan_sync_enabled: true })
    fireEvent.click(button('Make a code'))
    expect(await screen.findByText('012345')).toBeVisible()
    expect(screen.getByText(/Expires in 4:\d\d · http:\/\/book.test:18990/)).toBeVisible()
    fireEvent.click(button('Studio mini'))
    expect(screen.getByLabelText('Address of the other one')).toHaveValue('http://mini.test')
    expect(button('Pair')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '001234' } })
    fireEvent.click(button('Pair'))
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
    fireEvent.change(await screen.findByLabelText('Server address'), {
      target: { value: peer.endpoint_url },
    })
    fireEvent.change(screen.getByLabelText('Code of the server'), { target: { value: '012345' } })
    fireEvent.click(button('Connect'))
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
    fireEvent.click(button('More · NAS'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpair' }))
    fireEvent.click(screen.getByTestId('peer-revoke-yes'))
    expect(await screen.findByText('No paired devices yet.')).toBeVisible()
    expect(calls).toContainEqual({ path: '/sync/peers/p1', method: 'DELETE', body: {} })
  })

  it.each([
    ['Keep this one', 'keep_local'],
    ['Take the other one', 'keep_remote'],
    ['Keep both', 'keep_both'],
    ['Merge by hand', 'manual_merge'],
  ])('compares aligned lines and resolves using %s', async (label, strategy) => {
    const calls = mount()
    fireEvent.click(button(/^Sync conflicts/))
    fireEvent.click(await screen.findByRole('button', { name: /Cover/ }))
    const diff = within(screen.getByRole('region', { name: 'Compare versions' }))
    expect(diff.getByText('This device')).toBeVisible()
    expect(diff.getByText('The other one')).toBeVisible()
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
    expect(await screen.findByText('How it runs now')).toBeVisible()
    const embedded = within(screen.getByRole('region', { name: 'On this computer' }))
    expect(embedded.getByText('How it runs now')).toBeVisible()
    expect(screen.getByRole('region', { name: 'On a server or NAS' })).toBeVisible()
    fireEvent.change(screen.getByLabelText('Server address'), {
      target: { value: 'http://nas.test:18990' },
    })
    fireEvent.click(button('Try the connection'))
    expect(await screen.findByText('Connected. It is Weft.')).toBeVisible()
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
      await screen.findByText('This desktop version cannot run anywhere else yet.'),
    ).toBeVisible()
    expect(screen.getByLabelText('Server address')).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Use the server' })).toBeNull()
  })

  it('preserves local state when the native target switch fails', async () => {
    vi.spyOn(host, 'kind', 'get').mockReturnValue('mygo')
    const switchTarget = vi.fn().mockRejectedValue(new Error('Target unavailable'))
    Object.defineProperty(host, 'setServerTarget', { value: switchTarget, configurable: true })
    try {
      mount()
      fireEvent.click(button('Running & diagnostics'))
      const url = await screen.findByLabelText('Server address')
      expect(button('Use the server')).toBeDisabled()
      fireEvent.change(url, { target: { value: 'https://nas.test' } })
      fireEvent.click(button('Use the server'))
      await waitFor(() =>
        expect(switchTarget).toHaveBeenCalledWith('headless', 'https://nas.test', 'nas.test', ''),
      )
      await waitFor(() =>
        expect(useUIStore.getState().toasts.at(-1)?.title).toBe(
          'That action could not be completed. Please try again.',
        ),
      )
      expect(
        within(screen.getByRole('region', { name: 'On this computer' })).getByText(
          'How it runs now',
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
    fireEvent.click(await screen.findByRole('button', { name: 'Make a code' }))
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

  it('keeps what this browser stores to the part about running, and draws no cards', async () => {
    mount((path) => (path === '/health' ? { ok: true } : undefined))
    await screen.findByTestId('sync-identity-summary')
    for (const part of ['Account', 'Devices & sync', 'Sync conflicts']) {
      fireEvent.click(button(new RegExp(`^${part}`)))
      expect(screen.queryByTestId('sync-diagnostics-panel')).toBeNull()
      expect(document.querySelector('.at-card')).toBeNull()
    }
    fireEvent.click(button('Running & diagnostics'))
    const diag = await screen.findByTestId('sync-diagnostics-panel')
    for (const id of ['diag-query-count', 'diag-refresh-btn', 'diag-clear-media-btn']) expect(within(diag).getByTestId(id)).toBeVisible()
    fireEvent.click(screen.getByTestId('diag-ping-btn'))
    await waitFor(() => expect(screen.getByTestId('diag-ping-result').textContent).toContain('OK'))
  })
})
