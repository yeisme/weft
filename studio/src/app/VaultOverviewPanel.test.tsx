import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { VaultOverviewPanel } from './VaultOverviewPanel'

describe('VaultOverviewPanel recovery', () => {
  beforeEach(() => {
    setStudioLocale('en')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'facets unavailable' }), { status: 503 }),
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows unavailable state and retry instead of zeroed overview metrics', async () => {
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <VaultOverviewPanel onFilterByTag={vi.fn()} onFilterByColor={vi.fn()} />
      </QueryClientProvider>,
    )

    const error = await screen.findByTestId('vault-overview-error')
    expect(error).toHaveTextContent('Vault overview data is unavailable right now.')
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
    expect(screen.getByTestId('vault-overview-retry')).toHaveTextContent('Retry overview')

    fireEvent.click(screen.getByTestId('vault-overview-retry'))
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2))
  })
})
