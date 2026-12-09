import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UserSyncFooter } from '../../app/UserSyncFooter'
import { AuthModal } from './AuthModal'
import { createStudioQueryClient } from '../../state/queryClient'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'

const localUser = { id: 'local-1', handle: 'local', display_name: 'Local creator', auth_kind: 'local' }
const signedUser = { id: 'user-1', handle: 'ada', display_name: 'Ada', auth_kind: 'github' }
const workspace = { id: 'ws-1', name: 'Desk' }
const providers = ['github', 'google', 'feishu', 'oidc'].map((provider) => ({ provider, enabled: provider === 'github', client_id: provider === 'github' ? 'client' : '', redirect_uri: '', has_secret: false }))

function mount({ signedIn = false, unclaimed = false, tier = 'free', trialUsed = false }: { signedIn?: boolean; unclaimed?: boolean; tier?: string; trialUsed?: boolean } = {}) {
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input); const method = init?.method ?? 'GET'; const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined
    calls.push({ url, method, body })
    if (url.endsWith('/auth/me')) return Response.json({ user: signedIn ? { ...signedUser } : { ...localUser }, users: [], workspace, workspaces: [workspace], device_id: 'dev-1', runtime_mode: 'embedded', has_unclaimed_local: unclaimed })
    if (url.endsWith('/auth/oauth/providers')) return Response.json({ providers })
    if (url.endsWith('/license/status')) return Response.json({ tier, source: tier === 'free' ? 'none' : tier, pro_active: tier !== 'free', trial_active: tier === 'trial', trial_days_left: 12, trial_used: trialUsed, entitlement_mode: 'soft', license: null, limits: {}, usage: {} })
    if (url.endsWith('/license/trial:start')) return Response.json({ tier: 'trial', source: 'trial', pro_active: true, trial_active: true, trial_days_left: 14, trial_used: true, entitlement_mode: 'soft', limits: {}, usage: {} })
    if (url.endsWith('/license/activate')) return Response.json({ tier: 'pro', source: 'license_key', pro_active: true, trial_active: false, trial_days_left: 0, trial_used: true, entitlement_mode: 'soft', license: { key_id: 'key-1', plan: 'Pro', edition: 'Perpetual', holder: 'Ada', seats: 1 }, limits: {}, usage: {} })
    if (url.endsWith('/auth/claim-local')) return Response.json({ claimed: true, claim: { id: 'claim-1', from_user_id: 'local-1', to_user_id: 'user-1', migrated_workspaces: 2, migrated_devices: 1, migrated_oplog: 8, claimed_at: new Date().toISOString() }, user: signedUser, workspace })
    return Response.json({})
  })
  const qc = createStudioQueryClient()
  render(<QueryClientProvider client={qc}><MemoryRouter><AuthModal /><UserSyncFooter /></MemoryRouter></QueryClientProvider>)
  return calls
}

beforeEach(() => { setStudioLocale('en'); useUIStore.setState({ authModal: { open: true, tab: 'login' }, toasts: [] }) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('M16 AuthModal', () => {
  it('renders and switches all three tabs', async () => {
    mount()
    expect(await screen.findByRole('button', { name: 'OAuth Sign In' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Headless Server' }))
    expect(screen.getByText('Connect a self-hosted backend')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Weft Pro' }))
    expect((await screen.findAllByText('Local Free')).length).toBeGreaterThan(0)
  })

  it('shows a reason banner and starts the no-login trial in one click', async () => {
    mount()
    useUIStore.getState().openAuthModal('license', 'max_workspaces')
    expect(await screen.findByText('This capability uses Pro')).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: 'Start 14-Day Free Trial (No Login)' }))
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)?.title).toBe('Pro trial started'))
  })

  it('handles offline key errors and successful activation', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Weft Pro' }))
    const form = await screen.findByLabelText('Offline Ed25519 license key')
    fireEvent.change(form, { target: { value: 'bad' } }); fireEvent.submit(form.closest('form')!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a key')
    fireEvent.change(form, { target: { value: ' WEFT-PRO.payload.sig ' } }); fireEvent.submit(form.closest('form')!)
    await waitFor(() => expect(useUIStore.getState().toasts.at(-1)?.title).toBe('Offline license activated'))
  })

  it('closes cleanly and claims unclaimed local data after OAuth sign-in', async () => {
    mount({ signedIn: true, unclaimed: true })
    expect(await screen.findByText('Unclaimed local assets and canvases found')).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: 'Claim all local data' }))
    expect(await screen.findByText('Workspaces 2 · Devices 1 · Log entries 8')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(useUIStore.getState().authModal.open).toBe(false)
  })

  it('opens the modal from the footer and renders a Pro badge', async () => {
    cleanup(); useUIStore.setState({ authModal: { open: false, tab: 'login' } }); mount({ tier: 'pro' })
    const capsule = await screen.findByRole('link', { name: /Local creator/ })
    expect(await within(capsule).findByText('Pro')).toBeVisible()
    fireEvent.click(capsule)
    expect(useUIStore.getState().authModal.open).toBe(true)
  })
})
