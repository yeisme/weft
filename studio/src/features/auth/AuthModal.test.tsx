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

  it('opens account and sync from the footer without a Pro badge', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/auth/me')) return Response.json({ user: { auth_kind: 'local', display_name: 'Local creator' }, runtime_mode: 'embedded', open_conflicts: 0 })
      return Response.json({})
    })
    render(<QueryClientProvider client={createStudioQueryClient()}><MemoryRouter><UserSyncFooter /></MemoryRouter></QueryClientProvider>)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Pro' })).toBeNull()
  })
})
