import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useTagActions } from './useTagActions'

describe('useTagActions failure feedback', () => {
  beforeEach(() => {
    setStudioLocale('en')
    useUIStore.setState({ toasts: [], daemonReadonly: false })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('turns a failed group deletion into an error toast without throwing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'group unavailable' }), { status: 503 }),
    )
    const qc = createStudioQueryClient()
    const { result } = renderHook(() => useTagActions(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={qc}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>
      ),
    })

    await act(async () => {
      await result.current.handleDeleteGroup('grp_missing')
    })

    expect(useUIStore.getState().toasts.at(-1)).toMatchObject({
      tone: 'error',
      title: 'That action could not be completed. Please try again.',
    })
  })
})
