import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as captureApi from '../../api/endpoints/capture'
import * as researchApi from '../../api/endpoints/researchRuns'
import { useLibraryIngest } from './useLibraryIngest'

vi.mock('../../api/endpoints/capture', async (importOriginal) => ({
  ...(await importOriginal<typeof captureApi>()),
  captureUrl: vi.fn(),
}))

vi.mock('../../api/endpoints/researchRuns', async (importOriginal) => ({
  ...(await importOriginal<typeof researchApi>()),
  getResearchSettings: vi.fn(),
  startResearchRun: vi.fn(),
}))

const asset = { id: 'asset-1', title: 'Captured link' } as never
const run = { id: 'run-1', session_id: 'session-1', links: [], status: 'running', phase: 'reading', steps: [] } as never

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

function paste(text: string, target?: HTMLElement) {
  fireEvent.paste(target ?? window, {
    target,
    clipboardData: { types: ['text/plain'], getData: () => text },
  })
}

describe('useLibraryIngest pasted links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(researchApi.getResearchSettings).mockResolvedValue({ auto: true, limits: { max_pages: 10 } } as never)
    vi.mocked(researchApi.startResearchRun).mockResolvedValue({ run, merged: 0 } as never)
    vi.mocked(captureApi.captureUrl).mockResolvedValue({ asset } as never)
  })

  afterEach(() => vi.restoreAllMocks())

  it('starts one research run for unique links when auto research is on', async () => {
    renderHook(() => useLibraryIngest({ writeDisabled: false, onIngested: vi.fn() }), { wrapper })
    paste('https://example.com/story https://example.com/story?utm_source=copy')
    await waitFor(() => expect(researchApi.startResearchRun).toHaveBeenCalledTimes(1))
    expect(researchApi.startResearchRun).toHaveBeenCalledWith(expect.objectContaining({ urls: ['https://example.com/story'] }))
    expect(captureApi.captureUrl).not.toHaveBeenCalled()
  })

  it('captures each link once when auto research is off', async () => {
    vi.mocked(researchApi.getResearchSettings).mockResolvedValue({ auto: false, limits: { max_pages: 10 } } as never)
    renderHook(() => useLibraryIngest({ writeDisabled: false, onIngested: vi.fn() }), { wrapper })
    paste('https://example.com/one https://example.com/two')
    await waitFor(() => expect(captureApi.captureUrl).toHaveBeenCalledTimes(2))
    expect(captureApi.captureUrl).toHaveBeenNthCalledWith(1, expect.objectContaining({ url: 'https://example.com/one' }))
    expect(captureApi.captureUrl).toHaveBeenNthCalledWith(2, expect.objectContaining({ url: 'https://example.com/two' }))
  })

  it('captures links when starting research fails', async () => {
    vi.mocked(researchApi.startResearchRun).mockRejectedValue(new Error('offline'))
    renderHook(() => useLibraryIngest({ writeDisabled: false, onIngested: vi.fn() }), { wrapper })
    paste('https://example.com/retry')
    await waitFor(() => expect(captureApi.captureUrl).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://example.com/retry' })))
  })

  it('ignores surrounding words, editable targets, this page, and read-only mode', async () => {
    const input = document.createElement('input')
    document.body.append(input)
    renderHook(() => useLibraryIngest({ writeDisabled: false, onIngested: vi.fn() }), { wrapper })
    paste('read this https://example.com/story please')
    paste('https://example.com/input', input)
    paste(`${location.origin}/library`)
    await act(async () => { await Promise.resolve() })
    expect(researchApi.startResearchRun).not.toHaveBeenCalled()
    expect(captureApi.captureUrl).not.toHaveBeenCalled()
    cleanup()
    renderHook(() => useLibraryIngest({ writeDisabled: true, onIngested: vi.fn() }), { wrapper })
    paste('https://example.com/readonly')
    await act(async () => { await Promise.resolve() })
    expect(researchApi.startResearchRun).not.toHaveBeenCalled()
    expect(captureApi.captureUrl).not.toHaveBeenCalled()
    input.remove()
  })
})
