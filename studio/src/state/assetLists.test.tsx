import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, ListAssetsResponse } from '../api/types.gen'
import { cachedAssets, useAssetPages } from './assetLists'
import { queryKeys } from './queryClient'

const asset = (n: number) => ({ id: `a${n}`, title: `Thing ${n}` }) as AssetDTO
/** What the daemon does: a page is cut by position and never holds more than 200. */
let library: AssetDTO[]
const asked: string[] = []

function serve(input: RequestInfo | URL) {
  const url = new URL(String(input), 'http://localhost')
  asked.push(url.search)
  const from = Number(url.searchParams.get('cursor') || 0)
  const to = Math.min(library.length, from + Math.min(200, Number(url.searchParams.get('limit'))))
  const body: ListAssetsResponse = { items: library.slice(from, to), total: library.length, next_cursor: to < library.length ? String(to) : undefined }
  return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }))
}

describe('lists of assets', () => {
  let client: QueryClient
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    library = Array.from({ length: 450 }, (_, i) => asset(i))
    asked.length = 0
    vi.stubGlobal('fetch', vi.fn(serve))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reaches the last asset of a library with more than one answer can hold', async () => {
    const { result } = renderHook(() => useAssetPages({ sort: 'newest' }), { wrapper })
    await waitFor(() => expect(result.current.items).toHaveLength(120))
    expect(result.current.total).toBe(450)
    for (let i = 0; i < 5 && result.current.hasMore; i++) {
      const before = result.current.items.length
      act(() => result.current.loadMore())
      await waitFor(() => expect(result.current.items.length).toBeGreaterThan(before))
    }
    expect(result.current.items.map((a) => a.id)).toEqual(library.map((a) => a.id))
    expect(result.current.hasMore).toBe(false)
    expect(asked).toHaveLength(3)
  })

  it('asks once and then waits for the button when the next page does not come', async () => {
    const { result } = renderHook(() => { const list = useAssetPages({}); useEffect(() => { if (list.hasMore) list.loadAhead() }); return list }, { wrapper })
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) =>
      String(input).includes('cursor') ? Promise.reject(new Error('gone')) : serve(input)))
    await waitFor(() => expect(result.current.query.isFetchNextPageError).toBe(true))
    await act(() => new Promise((done) => { setTimeout(done, 60) }))
    const tries = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('cursor')).length
    expect(tries()).toBe(1)
    expect(result.current.items).toHaveLength(120)
    vi.stubGlobal('fetch', vi.fn(serve))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items).toHaveLength(450))
  })

  it('shows an asset once when a new one has moved it onto the next page', async () => {
    const { result } = renderHook(() => useAssetPages({}), { wrapper })
    await waitFor(() => expect(result.current.items).toHaveLength(120))
    library = [asset(999), ...library]
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items.length).toBeGreaterThan(120))
    const ids = result.current.items.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps the old list on screen until the new one is there', async () => {
    const { result, rerender } = renderHook(({ q }) => useAssetPages({ q }), { wrapper, initialProps: { q: '' } })
    await waitFor(() => expect(result.current.items).toHaveLength(120))
    library = [asset(7)]
    rerender({ q: 'seven' })
    expect(result.current.items).toHaveLength(120)
    await waitFor(() => expect(result.current.items).toHaveLength(1))
  })

  it('finds assets in single lists and in lists of pages, each of them once', () => {
    client.setQueryData(queryKeys.vaultAssets({ limit: 6 }), { items: [asset(1), asset(2)], total: 2 })
    client.setQueryData(queryKeys.vaultAssetPages({}), { pages: [{ items: [asset(2), asset(3)], total: 4 }, { items: [asset(4)], total: 4 }], pageParams: ['', '2'] })
    expect(cachedAssets(client).map((a) => a.id).sort()).toEqual(['a1', 'a2', 'a3', 'a4'])
  })
})
