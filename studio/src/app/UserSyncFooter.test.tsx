import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { UserSyncFooter } from './UserSyncFooter'

describe('UserSyncFooter recovery', () => {
  beforeEach(() => {
    setStudioLocale('en')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'status unavailable' }), { status: 503 }),
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows explicit unavailable status and retries status queries', async () => {
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <UserSyncFooter assetCount={3} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(
      (await screen.findAllByText('Sync data is unavailable. Retry to load it again.')).length,
    ).toBeGreaterThan(0)
    const retry = screen.getByTestId('user-sync-retry')
    expect(retry).toBeInTheDocument()
    fireEvent.click(retry)
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(6))
  })
})
