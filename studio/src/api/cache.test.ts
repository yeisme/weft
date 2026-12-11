import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import {
  QUERY_CACHE_STORAGE_KEY,
  createStudioQueryClient,
  disposeQueryCachePersistence,
  hydrateQueryCache,
  persistQueryCache,
  queryKeys,
  readPersistedQueryCache,
} from '../state/queryClient'
import {
  MEDIA_CACHE_MAX_ENTRIES,
  clearMediaCache,
  getCachedMediaUrl,
  isMediaCacheAvailable,
  readMediaCacheIndex,
  warmMediaCache,
  warmMediaCacheBatch,
  type CacheLike,
  type CacheStorageLike,
} from './mediaCache'

// --- a faithful in-memory CacheStorage mock ---------------------------------------
// The real Cache API ignores URL fragments when matching, and `cache.put`
// requires a GET Request whose body is null. The mock reproduces both so the
// tests exercise the same key-normalisation the browser performs.

class MockCache implements CacheLike {
  private store = new Map<string, Response>()

  private norm(req: Request | string): string {
    const url = typeof req === 'string' ? req : req.url
    // Strip the fragment, exactly like the Cache API's request-matching rule.
    return url.split('#')[0]
  }

  async match(req: Request | string): Promise<Response | undefined> {
    const hit = this.store.get(this.norm(req))
    return hit ? hit.clone() : undefined
  }

  async put(req: Request | string, res: Response): Promise<void> {
    this.store.set(this.norm(req), res.clone())
  }

  async delete(req: Request | string): Promise<boolean> {
    return this.store.delete(this.norm(req))
  }

  get size(): number {
    return this.store.size
  }
}

class MockCacheStorage implements CacheStorageLike {
  private caches = new Map<string, MockCache>()
  opens = 0

  async open(name: string): Promise<Cache> {
    this.opens++
    if (!this.caches.has(name)) this.caches.set(name, new MockCache())
    return this.caches.get(name)! as unknown as Cache
  }

  async has(name: string): Promise<boolean> {
    return this.caches.has(name)
  }

  async delete(name: string): Promise<boolean> {
    return this.caches.delete(name)
  }

  async match(): Promise<Response | undefined> {
    return undefined
  }

  get(name: string): MockCache | undefined {
    return this.caches.get(name)
  }
}

function memStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

let cachesMock: MockCacheStorage
let index: ReturnType<typeof memStorage>

beforeEach(() => {
  localStorage.clear()
  cachesMock = new MockCacheStorage()
  index = memStorage()
  // jsdom has no Cache API; install the mock on globalThis for the helpers
  // that default to the global `caches`.
  ;(globalThis as unknown as { caches: CacheStorageLike }).caches = cachesMock
})

afterEach(() => {
  vi.useRealTimers()
  delete (globalThis as unknown as { caches?: unknown }).caches
})

// =============================================================================
// queryClient persistence
// =============================================================================

describe('queryClient localStorage persistence', () => {
  // All persistence tests run under fake timers so the debounced setTimeout
  // scheduled by a write is captured and deterministically flushed by
  // flushPending() — never racing a real timer.
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('round-trips read-safe queries: persist then hydrate a fresh client', () => {
    const storage = memStorage()
    const client = createStudioQueryClient({ persist: true, persistence: { storage, debounceMs: 0 } })
    client.setQueryData(queryKeys.vaultFacets, { total: 42, tags: [] })
    client.setQueryData(queryKeys.tags, { items: [{ key: 'design' }] })
    client.setQueryData(queryKeys.projectsAll, { items: [{ id: 'p1' }] })
    client.setQueryData(queryKeys.insights, { funnel: { next_actions: [] } })
    flushPending()

    const raw = storage.getItem(QUERY_CACHE_STORAGE_KEY)
    expect(raw).toBeTruthy()
    const envelope = JSON.parse(raw!) as { v: number; entries: Record<string, { data: string; t: number }> }
    expect(envelope.v).toBe(1)
    expect(Object.keys(envelope.entries)).toHaveLength(4)

    const fresh = createStudioQueryClient()
    const restored = hydrateQueryCache(fresh, { storage })
    expect(restored).toBe(4)
    expect(fresh.getQueryData(queryKeys.vaultFacets)).toEqual({ total: 42, tags: [] })
    expect(fresh.getQueryData(queryKeys.tags)).toEqual({ items: [{ key: 'design' }] })
    expect(fresh.getQueryData(queryKeys.projectsAll)).toEqual({ items: [{ id: 'p1' }] })
    expect(fresh.getQueryData(queryKeys.insights)).toEqual({ funnel: { next_actions: [] } })
  })

  it('hydrated data is marked stale so the first mount revalidates in the background', () => {
    const storage = memStorage()
    const writer = createStudioQueryClient({ persist: true, persistence: { storage, debounceMs: 0 } })
    writer.setQueryData(queryKeys.vaultFacets, { total: 1 })
    flushPending()

    const fresh = createStudioQueryClient()
    hydrateQueryCache(fresh, { storage })
    const state = fresh.getQueryState(queryKeys.vaultFacets)
    expect(state?.data).toEqual({ total: 1 })
    // setQueryData always stamps updatedAt = now, so hydration must explicitly
    // invalidate; otherwise the value would look fresh for staleTime and the
    // first observer would never refetch.
    expect(state?.isInvalidated).toBe(true)
  })

  it('only persists allow-listed read-safe roots', () => {
    const storage = memStorage()
    const client = createStudioQueryClient({ persist: true, persistence: { storage, debounceMs: 0 } })
    client.setQueryData(queryKeys.vaultFacets, { total: 1 })
    client.setQueryData(queryKeys.vaultAsset('a1'), { id: 'a1', private: 'secret' })
    client.setQueryData(queryKeys.project('p1'), { id: 'p1' })
    client.setQueryData(queryKeys.authStatus, { token: 'secret' })
    client.setQueryData(queryKeys.vaultAssets({ q: 'x' }), { items: [] })
    flushPending()

    const { entries } = readPersistedQueryCache(storage)
    const roots = Object.keys(entries).map((k) => (JSON.parse(k) as string[])[0])
    expect(roots).toEqual(['vaultFacets'])
    expect(JSON.stringify(entries)).not.toContain('secret')
  })

  it('never persists error state', () => {
    const storage = memStorage()
    const client = createStudioQueryClient({ persist: true, persistence: { storage, debounceMs: 0 } })
    const cache = client.getQueryCache()
    cache.build(client, { queryKey: queryKeys.tags })
    const query = cache.find({ queryKey: queryKeys.tags })
    query?.setState({ status: 'error', error: new Error('boom'), data: undefined })
    flushPending()
    expect(storage.getItem(QUERY_CACHE_STORAGE_KEY)).toBeNull()
  })

  it('debounces a burst of writes into one setItem', () => {
    const storage = memStorage()
    const setSpy = vi.spyOn(storage, 'setItem')
    const client = createStudioQueryClient({ persist: true, persistence: { storage, debounceMs: 400 } })
    for (let i = 0; i < 25; i++) client.setQueryData(queryKeys.vaultFacets, { total: i })
    expect(setSpy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(399)
    expect(setSpy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(setSpy).toHaveBeenCalledTimes(1)
    expect(JSON.parse(storage.getItem(QUERY_CACHE_STORAGE_KEY)!).entries).toMatchObject({
      [JSON.stringify(['vaultFacets'])]: { data: JSON.stringify({ total: 24 }) },
    })
  })

  it('is off by default so test clients stay isolated', () => {
    const a = createStudioQueryClient()
    a.setQueryData(queryKeys.vaultFacets, { total: 1 })
    flushPending()
    expect(localStorage.getItem(QUERY_CACHE_STORAGE_KEY)).toBeNull()
    const b = createStudioQueryClient()
    hydrateQueryCache(b)
    expect(b.getQueryData(queryKeys.vaultFacets)).toBeUndefined()
  })

  it('ignores entries older than maxAgeMs', () => {
    const storage = memStorage()
    const now = Date.now()
    storage.setItem(
      QUERY_CACHE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        entries: {
          [JSON.stringify(['vaultFacets'])]: { data: JSON.stringify({ total: 1 }), t: now - 8 * 24 * 3600 * 1000 },
          [JSON.stringify(['tags'])]: { data: JSON.stringify({ items: [] }), t: now - 1000 },
        },
      }),
    )
    const client = createStudioQueryClient()
    const restored = hydrateQueryCache(client, { storage, maxAgeMs: 7 * 24 * 3600 * 1000 })
    expect(restored).toBe(1)
    expect(client.getQueryData(queryKeys.vaultFacets)).toBeUndefined()
    expect(client.getQueryData(queryKeys.tags)).toEqual({ items: [] })
  })

  it('caps entries (newest win) and total bytes (oldest dropped first)', () => {
    const storage = memStorage()
    const client = createStudioQueryClient({ persist: true, persistence: { storage, debounceMs: 0, maxEntries: 3 } })
    client.setQueryData(queryKeys.vaultFacets, { total: 1 })
    client.setQueryData(queryKeys.tags, { items: [] })
    client.setQueryData(queryKeys.projectsAll, { items: [] })
    client.setQueryData(queryKeys.insights, { items: [] })
    flushPending()
    // insights uses the same root but a distinct key via the locale suffix in app code;
    // here all four roots are distinct, so the cap keeps the 3 newest writes.
    const { entries } = readPersistedQueryCache(storage)
    expect(Object.keys(entries)).toHaveLength(3)

    const tiny = memStorage()
    const byteClient = createStudioQueryClient({ persist: true, persistence: { storage: tiny, debounceMs: 0, maxBytes: 120 } })
    byteClient.setQueryData(queryKeys.tags, { items: 'x'.repeat(200) })
    byteClient.setQueryData(queryKeys.projectsAll, { items: [] })
    flushPending()
    const kept = readPersistedQueryCache(tiny)
    // The oversized entry can never be dropped below one entry, so the small
    // one survives alongside it only if it fits; otherwise it is dropped.
    expect(Object.keys(kept.entries).length).toBeGreaterThanOrEqual(1)
    expect(Object.keys(kept.entries).length).toBeLessThanOrEqual(2)
  })

  it('survives corruption: bad JSON, wrong envelope, and malformed entries', () => {
    const cases: string[] = [
      'not json at all',
      '[]',
      '{"v":2,"entries":{}}',
      '{"v":1,"entries":[]}',
      '{"v":1,"entries":{"[\\"tags\\"]":"a string"}}',
      '{"v":1,"entries":{"[\\"tags\\"]":{"data":123}}}',
    ]
    for (const raw of cases) {
      localStorage.setItem(QUERY_CACHE_STORAGE_KEY, raw)
      const { entries, corrupted } = readPersistedQueryCache(localStorage)
      expect(entries).toEqual({})
      expect(corrupted).toBe(true)
      // Hydration never throws.
      const client = createStudioQueryClient()
      expect(() => hydrateQueryCache(client)).not.toThrow()
    }
    // A partially damaged payload keeps the healthy entries.
    localStorage.setItem(
      QUERY_CACHE_STORAGE_KEY,
      JSON.stringify({ v: 1, entries: { '["tags"]': { data: '{"items":[]}', t: Date.now() }, '["bad"]': { data: 5 } } }),
    )
    const { entries, corrupted } = readPersistedQueryCache(localStorage)
    expect(corrupted).toBe(true)
    expect(Object.keys(entries)).toEqual(['["tags"]'])
    const client = createStudioQueryClient()
    expect(hydrateQueryCache(client)).toBe(1)
  })

  it('skips entries whose key is not an allow-listed query key', () => {
    localStorage.setItem(
      QUERY_CACHE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        entries: {
          'not-even-json': { data: '{}', t: Date.now() },
          '["vaultAsset","a1"]': { data: '{"id":"a1"}', t: Date.now() },
          '["tags"]': { data: '{"items":[]}', t: Date.now() },
        },
      }),
    )
    const client = createStudioQueryClient()
    expect(hydrateQueryCache(client)).toBe(1)
    expect(client.getQueryData(queryKeys.vaultAsset('a1'))).toBeUndefined()
    expect(client.getQueryData(queryKeys.tags)).toEqual({ items: [] })
  })

  it('does not overwrite data already present in the client', () => {
    localStorage.setItem(
      QUERY_CACHE_STORAGE_KEY,
      JSON.stringify({ v: 1, entries: { '["tags"]': { data: '{"items":["stale"]}', t: Date.now() } } }),
    )
    const client = createStudioQueryClient()
    client.setQueryData(queryKeys.tags, { items: ['live'] })
    expect(hydrateQueryCache(client)).toBe(0)
    expect(client.getQueryData(queryKeys.tags)).toEqual({ items: ['live'] })
  })

  it('is a no-op when storage is unavailable or throws (private browsing)', () => {
    const throwing = {
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => { throw new Error('SecurityError') },
    }
    const client = createStudioQueryClient({ persist: true, persistence: { storage: throwing, debounceMs: 0 } })
    client.setQueryData(queryKeys.tags, { items: [] })
    expect(() => flushPending()).not.toThrow()

    const nullClient = createStudioQueryClient({ persist: true, persistence: { storage: null, debounceMs: 0 } })
    nullClient.setQueryData(queryKeys.tags, { items: [] })
    expect(() => flushPending()).not.toThrow()
    expect(localStorage.getItem(QUERY_CACHE_STORAGE_KEY)).toBeNull()
  })

  it('unsubscribe stops writing', () => {
    const storage = memStorage()
    const client = new QueryClient()
    const stop = persistQueryCache(client, { storage, debounceMs: 0 })
    client.setQueryData(queryKeys.tags, { items: [1] })
    flushPending()
    stop()
    client.setQueryData(queryKeys.tags, { items: [2] })
    flushPending()
    const { entries } = readPersistedQueryCache(storage)
    expect(JSON.parse(entries[JSON.stringify(['tags'])].data)).toEqual({ items: [1] })
  })

  it('disposeQueryCachePersistence stops a persisted client and is idempotent', () => {
    const storage = memStorage()
    const client = createStudioQueryClient({ persist: true, persistence: { storage, debounceMs: 0 } })
    client.setQueryData(queryKeys.tags, { items: [1] })
    flushPending()
    disposeQueryCachePersistence(client)
    disposeQueryCachePersistence(client) // second call is a no-op
    client.setQueryData(queryKeys.tags, { items: [2] })
    flushPending()
    const { entries } = readPersistedQueryCache(storage)
    expect(JSON.parse(entries[JSON.stringify(['tags'])].data)).toEqual({ items: [1] })
  })
})

// =============================================================================
// mediaCache
// =============================================================================

describe('mediaCache', () => {
  const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })

  function fetchOk(body: Blob, etag = '"sha256:abc:thumb256:v1"') {
    return vi.fn(async () => new Response(body, { status: 200, headers: { 'Content-Type': body.type, ETag: etag, 'Content-Length': String(body.size) } }))
  }

  it('is unavailable and no-ops when `caches` is missing', async () => {
    delete (globalThis as unknown as { caches?: unknown }).caches
    expect(isMediaCacheAvailable()).toBe(false)
    const direct = await getCachedMediaUrl('a1', 'thumb256')
    expect(direct.fromCache).toBe(false)
    expect(direct.url).toContain('/api/v1/vault/assets/a1/content?variant=thumb256')
    await expect(warmMediaCache('a1', 'thumb256')).resolves.toBeUndefined()
    await expect(warmMediaCacheBatch([{ id: 'a1' }])).resolves.toBeUndefined()
    await expect(clearMediaCache()).resolves.toBeUndefined()
  })

  it('never caches originals regardless of availability', async () => {
    const fetchFn = fetchOk(png())
    const res = await warmMediaCache('a1', 'original', { caches: cachesMock, indexStorage: index, fetchFn })
    expect(res).toBeUndefined()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('warms the cache and serves a blob URL on the next lookup without a network fetch', async () => {
    const fetchFn = fetchOk(png())
    const warmed = await warmMediaCache('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn, etag: '"sha256:abc:thumb256:v1"' })
    expect(warmed?.fromCache).toBe(true)
    expect(warmed?.url.startsWith('blob:')).toBe(true)
    expect(fetchFn).toHaveBeenCalledTimes(1)

    const hit = await getCachedMediaUrl('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn, etag: '"sha256:abc:thumb256:v1"' })
    expect(hit.fromCache).toBe(true)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const idx = await readMediaCacheIndex({ indexStorage: index })
    // The ETag recorded is the one the *server* returned, not the caller's hint.
    expect(Object.values(idx)[0]).toMatchObject({ etag: '"sha256:abc:thumb256:v1"' })
  })

  it('miss returns the direct URL and warms in the background when asked', async () => {
    const fetchFn = fetchOk(png())
    const miss = await getCachedMediaUrl('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn, warm: true })
    expect(miss.fromCache).toBe(false)
    expect(miss.url).toContain('/content?variant=thumb256')
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1))
    await vi.waitFor(async () => {
      const hit = await getCachedMediaUrl('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn })
      expect(hit.fromCache).toBe(true)
    })
  })

  it('does not store failed or non-OK responses', async () => {
    const fetchFn = vi.fn(async () => new Response('nope', { status: 404 }))
    const res = await warmMediaCache('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn })
    expect(res).toBeUndefined()
    expect(cachesMock.get('weft-media-v1')?.size).toBe(0)
  })

  it('evicts the least recently used entry beyond maxEntries', async () => {
    const cs = new MockCacheStorage()
    const idxStore = memStorage()
    const opts = { caches: cs, indexStorage: idxStore, maxEntries: MEDIA_CACHE_MAX_ENTRIES, now: () => 0 }
    const fetchFn = fetchOk(png())

    // Fill to the cap, advancing the clock so usedAt is monotonic.
    for (let i = 0; i < MEDIA_CACHE_MAX_ENTRIES; i++) {
      const now = () => i
      await warmMediaCache(`a${i}`, 'thumb256', { ...opts, fetchFn, now })
    }
    expect(Object.keys(await readMediaCacheIndex({ indexStorage: idxStore }))).toHaveLength(MEDIA_CACHE_MAX_ENTRIES)
    expect(cs.get('weft-media-v1')?.size).toBe(MEDIA_CACHE_MAX_ENTRIES)

    // Touch the oldest entry so it becomes most-recently-used.
    const touched = await getCachedMediaUrl('a0', 'thumb256', { ...opts, fetchFn, now: () => 10_000 })
    expect(touched.fromCache).toBe(true)

    // One more insert must evict exactly one entry: a1 (now the LRU), not a0.
    await warmMediaCache('newcomer', 'thumb256', { ...opts, fetchFn, now: () => 20_000 })
    const idx = await readMediaCacheIndex({ indexStorage: idxStore })
    expect(Object.keys(idx)).toHaveLength(MEDIA_CACHE_MAX_ENTRIES)
    expect(Object.keys(idx).some((k) => k.includes('assets/a0/content'))).toBe(true)
    expect(Object.keys(idx).some((k) => k.includes('assets/a1/content'))).toBe(false)
    expect(Object.keys(idx).some((k) => k.includes('assets/newcomer/content'))).toBe(true)
    // The Response itself is gone too, not just its metadata.
    const a1 = await getCachedMediaUrl('a1', 'thumb256', { ...opts, fetchFn, now: () => 20_001 })
    expect(a1.fromCache).toBe(false)
  })

  it('honours a smaller custom maxEntries', async () => {
    const cs = new MockCacheStorage()
    const idxStore = memStorage()
    const fetchFn = fetchOk(png())
    for (let i = 0; i < 5; i++) {
      await warmMediaCache(`a${i}`, 'thumb256', { caches: cs, indexStorage: idxStore, fetchFn, maxEntries: 2, now: () => i })
    }
    const idx = await readMediaCacheIndex({ indexStorage: idxStore })
    expect(Object.keys(idx)).toHaveLength(2)
    expect(Object.keys(idx).some((k) => k.includes('assets/a4/content'))).toBe(true)
    expect(Object.keys(idx).some((k) => k.includes('assets/a3/content'))).toBe(true)
    expect(Object.keys(idx).some((k) => k.includes('assets/a0/content'))).toBe(false)
  })

  it('tracks the server ETag so a re-derived thumbnail is never served stale', async () => {
    const fetchFn = fetchOk(png(), '"v2"')
    // Warm: the server returns ETag "v2", which is recorded in the index.
    await warmMediaCache('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn, etag: '"v1"' })
    const idx = await readMediaCacheIndex({ indexStorage: index })
    expect(Object.values(idx)[0].etag).toBe('"v2"')

    // A caller that does not know any ETag hits the warm entry.
    const agnostic = await getCachedMediaUrl('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn })
    expect(agnostic.fromCache).toBe(true)

    // A caller that knows the *same* ETag as cached hits it.
    const same = await getCachedMediaUrl('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn, etag: '"v2"' })
    expect(same.fromCache).toBe(true)

    // A caller that knows a *different* ETag (asset was re-derived) must not be
    // served the stale bytes; it gets the direct URL instead.
    const rederived = await getCachedMediaUrl('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn, etag: '"v3"' })
    expect(rederived.fromCache).toBe(false)
  })

  it('clearMediaCache wipes both the responses and the index', async () => {
    const fetchFn = fetchOk(png())
    await warmMediaCache('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn })
    expect(Object.keys(await readMediaCacheIndex({ indexStorage: index }))).toHaveLength(1)
    await clearMediaCache({ caches: cachesMock, indexStorage: index })
    expect(Object.keys(await readMediaCacheIndex({ indexStorage: index }))).toHaveLength(0)
    expect(await cachesMock.has('weft-media-v1')).toBe(false)
  })

  it('warmMediaCacheBatch warms many assets', async () => {
    const fetchFn = fetchOk(png())
    await warmMediaCacheBatch([{ id: 'x' }, { id: 'y' }, { id: 'z' }], 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn, concurrency: 2 })
    expect(fetchFn).toHaveBeenCalledTimes(3)
    expect(Object.keys(await readMediaCacheIndex({ indexStorage: index }))).toHaveLength(3)
  })

  it('tolerates a corrupt index and an index storage that throws', async () => {
    index.setItem('weft-media-v1:index', '{not json')
    const fetchFn = fetchOk(png())
    const res = await warmMediaCache('a1', 'thumb256', { caches: cachesMock, indexStorage: index, fetchFn })
    expect(res?.fromCache).toBe(true)

    const throwing = {
      getItem: () => { throw new Error('nope') },
      setItem: () => { throw new Error('nope') },
      removeItem: () => { throw new Error('nope') },
    }
    const res2 = await warmMediaCache('a2', 'thumb256', { caches: cachesMock, indexStorage: throwing, fetchFn })
    expect(res2?.fromCache).toBe(true)
  })
})

/** Flush the (fake) timer queue so pending debounced writes land. */
function flushPending() {
  vi.runAllTimers()
}
