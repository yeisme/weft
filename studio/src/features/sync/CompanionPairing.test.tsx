import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload } from '../../api/sse'
import type { CompanionClientDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { CompanionClientsPanel } from './CompanionClientsPanel'
import { CompanionPairingListener, CompanionPairingModal } from './CompanionPairingModal'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const CLIPPER_CLIENT: CompanionClientDTO = {
  id: 'cmp_clipper_01',
  name: 'Weft Clipper',
  kind: 'clipper',
  allowed_origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
  scopes: ['capture', 'read', 'tag'],
  created_at: '2026-12-18T08:00:00Z',
  last_used_at: '2026-12-18T12:30:00Z',
}

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({ daemonReadonly: false, authLocked: false, toasts: [] })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('CompanionPairingListener & CompanionPairingModal', () => {
  it('opens on SSE companion.pair_requested, displays localized scopes & 6-digit code, and approves via API', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, method, body })
      if (url.endsWith('/api/v1/companion/pair/chg_01:approve') && method === 'POST') {
        return json({ challenge_id: 'chg_01', status: 'approved', approved: true, client: CLIPPER_CLIENT })
      }
      return json({ items: [CLIPPER_CLIENT] })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <CompanionPairingListener />
      </QueryClientProvider>,
    )

    expect(screen.queryByTestId('companion-pairing-modal')).toBeNull()

    act(() => {
      handleSSEPayload(
        'companion.pair_requested',
        JSON.stringify({
          challenge_id: 'chg_01',
          code: '482910',
          name: 'Weft Clipper',
          kind: 'clipper',
          allowed_origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
          scopes: ['capture', 'read'],
          expires_at: new Date(Date.now() + 115_000).toISOString(),
        }),
        qc,
      )
    })

    expect(await screen.findByTestId('companion-pairing-modal')).toBeVisible()
    expect(screen.getByTestId('companion-pairing-code')).toHaveTextContent('482 910')
    expect(screen.getByText('Browser clipper')).toBeVisible()
    expect(screen.getByText('add to it · read the library')).toBeVisible()
    expect(screen.getByText('chrome-extension://abcdefghijklmnopabcdefghijklmnop')).toBeVisible()

    fireEvent.click(screen.getByTestId('companion-pair-approve'))

    await waitFor(() =>
      expect(calls).toContainEqual({
        url: '/api/v1/companion/pair/chg_01:approve',
        method: 'POST',
        body: { code: '482910', scopes: ['capture', 'read'], approved: true },
      }),
    )
    await waitFor(() => expect(screen.queryByTestId('companion-pairing-modal')).toBeNull())
    expect(useUIStore.getState().toasts.some((toast) => toast.title === 'Paired Weft Clipper')).toBe(true)
  })

  it('queues concurrent challenges and denies cleanly', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      })
      return json({ status: 'denied', denied: true })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <CompanionPairingListener />
      </QueryClientProvider>,
    )

    act(() => {
      handleSSEPayload(
        'companion.pair_requested',
        JSON.stringify({
          challenge_id: 'chg_a',
          code: '111222',
          name: 'First App',
          kind: 'custom',
          scopes: ['read'],
          expires_at: new Date(Date.now() + 90_000).toISOString(),
        }),
        qc,
      )
      handleSSEPayload(
        'companion.pair_requested',
        JSON.stringify({
          challenge_id: 'chg_b',
          code: '333444',
          name: 'Raycast',
          kind: 'raycast',
          scopes: ['read', 'capture'],
          expires_at: new Date(Date.now() + 90_000).toISOString(),
        }),
        qc,
      )
    })

    expect(await screen.findByText('+1 waiting')).toBeVisible()
    expect(screen.getByTestId('companion-pairing-code')).toHaveTextContent('111 222')

    fireEvent.click(screen.getByTestId('companion-pair-deny'))

    await waitFor(() =>
      expect(calls).toContainEqual({
        url: '/api/v1/companion/pair/chg_a:approve',
        method: 'POST',
        body: { deny: true, approved: false },
      }),
    )
    expect(await screen.findByTestId('companion-pairing-code')).toHaveTextContent('333 444')
    expect(screen.getByText('Raycast extension')).toBeVisible()
  })

  it('disables Approve when challenge is expired or workspace is read-only', () => {
    const qc = createStudioQueryClient()
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <CompanionPairingModal
          challenge={{
            challenge_id: 'chg_exp',
            code: '999000',
            name: 'Expired App',
            kind: 'clipper',
            scopes: ['capture'],
            expires_at: '2000-01-01T00:00:00Z',
          }}
          onDone={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('companion-pair-approve')).toBeDisabled()
    expect(screen.getByTestId('companion-pairing-expiry')).toHaveTextContent('The code has expired')

    rerender(
      <QueryClientProvider client={qc}>
        <CompanionPairingModal
          readOnly
          challenge={{
            challenge_id: 'chg_ro',
            code: '654321',
            name: 'Clipper RO',
            kind: 'clipper',
            scopes: ['capture'],
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          }}
          onDone={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('companion-pair-approve')).toBeDisabled()
    expect(screen.getByText(/read-only/i)).toBeVisible()
  })
})

describe('CompanionClientsPanel', () => {
  it('lists who may get in with what they may do, and shuts one out after asking', async () => {
    let clients: CompanionClientDTO[] = [CLIPPER_CLIENT]
    const calls: Array<{ url: string; method: string }> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ url, method })
      if (url.endsWith('/api/v1/companion/clients') && method === 'GET') {
        return json({ items: clients })
      }
      if (url.endsWith(`/api/v1/companion/clients/${CLIPPER_CLIENT.id}`) && method === 'DELETE') {
        clients = []
        return json({ revoked: true, id: CLIPPER_CLIENT.id })
      }
      return json({ items: [] })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <CompanionClientsPanel readOnly={false} />
      </QueryClientProvider>,
    )

    const row = await screen.findByTestId(`companion-client-row-${CLIPPER_CLIENT.id}`)
    expect(row).toHaveTextContent('Weft Clipper')
    expect(row).toHaveTextContent('Browser clipper')
    expect(row).toHaveTextContent('add to it · read the library · edit tags and marks')
    expect(row).toHaveTextContent('chrome-extension://abcdefghijklmnopabcdefghijklmnop')

    fireEvent.click(screen.getByTestId(`companion-revoke-${CLIPPER_CLIENT.id}`))
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByTestId('companion-revoke-yes'))

    await waitFor(() =>
      expect(calls).toContainEqual({
        url: `/api/v1/companion/clients/${CLIPPER_CLIENT.id}`,
        method: 'DELETE',
      }),
    )
    expect(await screen.findByTestId('companion-clients-empty')).toBeVisible()
  })
})
