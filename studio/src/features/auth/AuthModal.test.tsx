import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UserSyncFooter } from '../../app/UserSyncFooter'
import { createStudioQueryClient } from '../../state/queryClient'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { AuthModal } from './AuthModal'

beforeEach(() => { setStudioLocale('en'); useUIStore.setState({ authModal: { open: true, tab: 'login' }, toasts: [] }) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('AuthModal', () => {
  it('renders only login and headless tabs', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ providers: [] }), { status: 200 }))
    render(<QueryClientProvider client={createStudioQueryClient()}><MemoryRouter><AuthModal /></MemoryRouter></QueryClientProvider>)
    expect(screen.getByRole('button', { name: 'OAuth Sign In' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Headless Server' })).toBeVisible()
    expect(screen.queryByText(/Pro|trial|license/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Headless Server' }))
    expect(screen.getByText('Connect a self-hosted backend')).toBeVisible()
  })

  it('is opened from the appearance menu at the foot of the side bar, with no Pro badge anywhere', async () => {
    useUIStore.setState({ authModal: { open: false, tab: 'login' } })
    const signedIn = { auth_kind: 'oauth', display_name: 'Ada' }
    let user: Record<string, string> = { auth_kind: 'local', display_name: 'Local creator' }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/auth/me')) return Response.json({ user, runtime_mode: 'embedded', open_conflicts: 0 })
      return Response.json({})
    })
    const footer = () => render(<QueryClientProvider client={createStudioQueryClient()}><MemoryRouter><UserSyncFooter /></MemoryRouter></QueryClientProvider>)
    footer()
    fireEvent.click(screen.getByRole('button', { name: 'Appearance and language' }))
    expect(screen.queryByText(/\bPro\b|trial|license/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(useUIStore.getState().authModal).toEqual({ open: true, tab: 'login' })

    // Signed in, the same row leads to the account.
    cleanup()
    user = signedIn
    useUIStore.setState({ authModal: { open: false, tab: 'login' } })
    footer()
    expect(await screen.findByText('Ada')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Appearance and language' }))
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Account & Sync' }))
    expect(useUIStore.getState().authModal.open).toBe(true)
  })
})
