import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { NotificationBell } from './NotificationBell'

const activity = {
  items: [
    { id: 'a1', kind: 'chat', title: 'First result', status: 'ok', session_id: 'session-1', asset_ids: [], needs_you: false, read: false, created_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:01:00Z' },
    { id: 'a2', kind: 'research', title: 'Needs approval', status: 'queued', session_id: 'session-2', asset_ids: [], needs_you: true, read: false, created_at: '2026-01-01T00:00:00Z' },
    { id: 'a3', kind: 'chat', title: 'Already seen', status: 'ok', session_id: 'session-3', asset_ids: [], needs_you: false, read: true, created_at: '2026-01-01T00:00:00Z' },
  ], unread: 2, active: 1,
}

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({ toastHistory: [], unreadToastCount: 0, activeSessionId: null, inspectorTab: 'details', rightDrawerMode: 'collapsed', inspectorOpen: false })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, _init) => {
    const url = String(input)
    if (url.startsWith('/api/v1/agent/activity:mark-read')) return Response.json({ items: [], unread: 0, active: 0 })
    if (url.includes('/api/v1/agent/activity')) return Response.json(activity)
    if (url.includes('/api/v1/acp/agents')) return Response.json({ items: [] })
    return Response.json({ items: [] })
  })
})

afterEach(() => vi.restoreAllMocks())

function renderBell() {
  return render(<QueryClientProvider client={createStudioQueryClient()}><NotificationBell /></QueryClientProvider>)
}

describe('NotificationBell', () => {
  it('shows the count of results nobody has seen', async () => {
    renderBell()
    fireEvent.click(await screen.findByTestId('toast-inbox-btn'))
    expect(await screen.findByTestId('bell-count')).toHaveTextContent('2')
    expect(screen.getByText('First result')).toBeInTheDocument()
  })

  it('marks an opened result read and shows its conversation', async () => {
    renderBell()
    fireEvent.click(await screen.findByTestId('toast-inbox-btn'))
    fireEvent.click(await screen.findByText('First result'))
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith('/api/v1/agent/activity:mark-read', expect.objectContaining({ method: 'POST' })))
    expect(useUIStore.getState().activeSessionId).toBe('session-1')
    expect(useUIStore.getState().agentPanel).toBe('thread')
  })

  it('marks all agent results read', async () => {
    renderBell()
    fireEvent.click(await screen.findByTestId('toast-inbox-btn'))
    fireEvent.click(screen.getByRole('button', { name: 'All read' }))
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith('/api/v1/agent/activity:mark-read', expect.objectContaining({ method: 'POST' })))
  })

  it('shows this page messages below agent results', async () => {
    useUIStore.setState({ toastHistory: [{ id: 'toast-1', tone: 'success', title: 'Saved here', description: 'A local message', createdAt: Date.now() }] })
    renderBell()
    fireEvent.click(await screen.findByTestId('toast-inbox-btn'))
    expect(await screen.findByText('Saved here')).toBeInTheDocument()
    expect(screen.getByText('A local message')).toBeInTheDocument()
  })
})
