import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../api/types.gen'
import { createStudioQueryClient, queryKeys } from '../state/queryClient'
import { useUnfiled } from './useUnfiled'
import type { ReactNode } from 'react'

const item = (id: string, collection_ids?: string[]): AssetDTO => ({
  id, title: id, collection_ids, blob_sha256: id, stage: 'spark', rating: 0, source_type: 'local', rights: 'internal', sensitivity: 'normal', qa_status: 'approved', revision: 1, created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z',
})

describe('unfiled look assets', () => {
  afterEach(() => vi.restoreAllMocks())

  it('follows assets that arrive in the query cache later', () => {
    const client = createStudioQueryClient()
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { callback(0); return 1 })
    const view = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useUnfiled(true), { wrapper: view })
    expect(result.current).toBeUndefined()
    act(() => { client.setQueryData(queryKeys.vaultAssets({}), { items: [item('loose')], total: 1 }) })
    expect(result.current?.map((asset) => asset.id)).toEqual(['loose'])
    expect(frame).toHaveBeenCalled()
  })
})
