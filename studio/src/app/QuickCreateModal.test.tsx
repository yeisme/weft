import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { useUndoStore } from '../state/undoStore'
import { StudioRoutes } from './AppRoutes'

/** What the daemon says when a test has nothing to say about it. The Agent sheet asks for its research limits on every page. */
const usual = (url: string) =>
  url === '/api/v1/research/settings'
    ? { auto: false, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 2, max_minutes: 5 }, choices: [] }
    : { items: [] }

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    leftDrawerPeeking: false,
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorTab: 'details',
    quickCreateOpen: false,
    quickCreateAction: 'menu',
    captureModalOpen: false,
    daemonReadonly: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AppShell Alt+N QuickCreateModal & Global Cmd+Z / Shift+Cmd+Z Undo/Redo', () => {
  it('opens QuickCreateModal on macOS Option+N (e.code === KeyN) and submits URL + research watch', async () => {
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
      calls.push({ url, method, body })

      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/capture/url' && method === 'POST') {
        return new Response(
          JSON.stringify({ asset: { id: 'ast_url_1', title: 'Swiss Type' } }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/research/watches' && method === 'POST') {
        return new Response(
          JSON.stringify({ id: 'rw_1', enabled: true }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify(usual(url)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // macOS Option+N reports key='Dead' or '˜' while code='KeyN'
    fireEvent.keyDown(window, { altKey: true, code: 'KeyN', key: 'Dead' })

    await waitFor(() => {
      expect(screen.getByTestId('quick-create-modal')).toBeInTheDocument()
    })
    for (const id of ['local', 'url', 'task', 'topic', 'project', 'smart_folder']) {
      expect(screen.getByTestId(`quick-create-action-${id}`)).toBeInTheDocument()
    }

    fireEvent.click(screen.getByTestId('quick-create-action-url'))
    fireEvent.change(screen.getByTestId('quick-create-url-input'), {
      target: { value: 'https://swissdesign.example.com' },
    })
    fireEvent.click(screen.getByTestId('quick-create-url-watch-toggle'))
    fireEvent.click(screen.getByTestId('quick-create-submit'))

    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/v1/capture/url' && c.method === 'POST')).toBe(true)
      expect(calls.some((c) => c.url === '/api/v1/research/watches' && c.method === 'POST')).toBe(
        true,
      )
    })
  })

  it('supports Alt+Shift+T direct task creation + global Cmd+Z / Shift+Cmd+Z yielding inside inputs', async () => {
    const undoFn = vi.fn()
    const redoFn = vi.fn()
    useUndoStore.getState().push({ label: '测试操作', undo: undoFn, redo: redoFn })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify(usual(url)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Cmd+Z inside search input must NOT trigger global undoStore
    const searchInput = screen.getByTestId('sooty-query-input')
    fireEvent.keyDown(searchInput, { key: 'z', metaKey: true })
    expect(undoFn).not.toHaveBeenCalled()

    // Cmd+Z on window triggers undoStore.undo()
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    await waitFor(() => {
      expect(undoFn).toHaveBeenCalledTimes(1)
      expect(useUndoStore.getState().future).toHaveLength(1)
    })

    // Shift+Cmd+Z triggers undoStore.redo()
    fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true })
    await waitFor(() => {
      expect(redoFn).toHaveBeenCalledTimes(1)
    })

    // Alt+Shift+T opens task form directly
    fireEvent.keyDown(window, { altKey: true, shiftKey: true, code: 'KeyT', key: 'ˇ' })
    await waitFor(() => {
      expect(screen.getByTestId('quick-create-task-title')).toBeInTheDocument()
    })
  })
})
