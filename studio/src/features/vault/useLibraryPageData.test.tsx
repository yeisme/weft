import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createStudioQueryClient } from '../../state/queryClient'
import { useLibraryPageData } from './useLibraryPageData'

const listAssetsMock = vi.fn()
const listCollectionsMock = vi.fn()

vi.mock('../../api/endpoints/vault', () => ({
  getAsset: vi.fn(),
  listAssets: (...args: unknown[]) => listAssetsMock(...args),
  listCollections: (...args: unknown[]) => listCollectionsMock(...args),
}))

describe('useLibraryPageData partial catalog recovery', () => {
  beforeEach(() => {
    listAssetsMock.mockReset()
    listCollectionsMock.mockReset()
    listAssetsMock.mockResolvedValue({ items: [{ id: 'asset-1', title: 'Reference' }], total: 1 })
    listCollectionsMock.mockRejectedValue(new Error('folder catalog unavailable'))
  })

  it('keeps loaded assets available when the folder catalog fails', async () => {
    const queryClient = createStudioQueryClient()
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/library']}>
          {children}
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { result } = renderHook(() => useLibraryPageData(), { wrapper })

    await waitFor(() => {
      expect(result.current.items).toHaveLength(1)
      expect(result.current.isFoldersError).toBe(true)
    })

    expect(result.current.isError).toBe(false)
    expect(result.current.isPartialError).toBe(false)
    expect(result.current.folders).toEqual([])

    listCollectionsMock.mockResolvedValue({ items: [{ id: 'folder-1', name: 'References' }] })
    act(() => result.current.retryFolders())
    await waitFor(() => expect(result.current.folders).toHaveLength(1))
    expect(result.current.isFoldersError).toBe(false)
  })
})
