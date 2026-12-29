import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sayName } from '../features/sync/firstNames'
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
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(4))
  })
})

describe('the name a new library comes with', () => {
  it('is said in the language of the page, and a name somebody gave is left alone', () => {
    expect(sayName('本地创作者', false)).toBe('Local creator')
    expect(sayName('本地创作者', true)).toBe('本地创作者')
    expect(sayName('默认工作区', false)).toBe('First workspace')
    expect(sayName('林夕', false)).toBe('林夕')
    expect(sayName(undefined, false)).toBe('')
  })
})
