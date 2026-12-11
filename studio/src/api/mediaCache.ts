import { resolveAssetMediaUrl } from './endpoints/vault'
import type { AssetDTO, MediaVariant } from './types.gen'

// --- M19 Wave 2B · browser Cache API media layer ---------------------------------
//
// The vault re-requests the same thumbnails (thumb256 / preview1024) every time
// a grid, rail or drawer scrolls into view. The server already answers with
// immutable ETags, so the browser's HTTP cache *could* serve them — but the
// WebView's HTTP cache is small, eviction is opaque, and a `<img src>` that
// misses blocks paint. This module makes the intent explicit: warm the Cache
// API for media we know we'll need, and hand components a `blob:` URL that
// resolves instantly from storage on the next visit.
//
// Bounds & safety:
//   * LRU metadata index capped at MEDIA_CACHE_MAX_ENTRIES; the least recently
//     used entry is evicted (both the metadata and the cached Response) first.
//   * Only `thumb256` and `preview1024` are cached. Originals can be hundreds
//     of megabytes and are streamed by the media server instead.
//   * One storage key per (asset id, variant). The server ETag is tracked in
//     the LRU index metadata: a caller that knows a newer ETag than the cached
//     bytes is never served stale media, and a re-derived thumbnail simply
//     overwrites the previous entry.
//   * No-op when `caches` / `caches.open` are unavailable (private browsing in
//     some WebViews, jsdom, Node). Nothing throws; callers simply get undefined.

export const MEDIA_CACHE_NAME = 'weft-media-v1'
export const MEDIA_CACHE_MAX_ENTRIES = 200

const INDEX_KEY = 'weft-media-v1:index'

export type CacheStorageLike = Pick<CacheStorage, 'open' | 'delete' | 'has' | 'match'>
// Only the operations the media layer actually uses. `keys` is deliberately
// omitted: entries are tracked via the bounded LRU index, not by enumerating
// the Cache, which keeps the structural type minimal and mock-friendly.
export type CacheLike = Pick<Cache, 'match' | 'put' | 'delete'>

interface MediaIndexEntry {
  etag?: string
  /** Unix ms of last access; drives LRU eviction. */
  usedAt: number
  /** Response body size in bytes when known. */
  size?: number
}

type MediaIndex = Record<string, MediaIndexEntry>

export interface MediaCacheOptions {
  /** Injected CacheStorage; defaults to the global `caches` when present. */
  caches?: CacheStorageLike | null
  /** Storage for the LRU index; defaults to localStorage when present. */
  indexStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  maxEntries?: number
  fetchFn?: typeof fetch
  now?: () => number
}

export interface CachedMedia {
  url: string
  etag?: string
  size?: number
  /** True when served from the Cache API without a network round-trip. */
  fromCache: boolean
}

let cachedCachePromise: Promise<CacheLike> | null = null
let activeCachesRef: CacheStorageLike | null = null

function globalCaches(): CacheStorageLike | null {
  try {
    if (typeof caches !== 'undefined' && caches && typeof caches.open === 'function') {
      return caches as unknown as CacheStorageLike
    }
  } catch {
    // Accessing `caches` can throw in locked-down contexts.
  }
  return null
}

function resolveCaches(opts?: MediaCacheOptions): CacheStorageLike | null {
  if (opts?.caches !== undefined) return opts.caches
  return globalCaches()
}

async function openCache(cs: CacheStorageLike | null): Promise<CacheLike | null> {
  if (!cs) return null
  if (cachedCachePromise && activeCachesRef === cs) return cachedCachePromise
  try {
    cachedCachePromise = cs.open(MEDIA_CACHE_NAME)
    activeCachesRef = cs
    return await cachedCachePromise
  } catch {
    cachedCachePromise = null
    activeCachesRef = null
    return null
  }
}

function resolveIndexStorage(opts?: MediaCacheOptions): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  if (opts?.indexStorage !== undefined) return opts.indexStorage
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch {
    // ignore
  }
  return null
}

function readIndex(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null): MediaIndex {
  if (!storage) return {}
  try {
    const raw = storage.getItem(INDEX_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as MediaIndex
  } catch {
    return {}
  }
}

function writeIndex(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null, idx: MediaIndex): void {
  if (!storage) return
  try {
    storage.setItem(INDEX_KEY, JSON.stringify(idx))
  } catch {
    // Quota / private mode: index is a hint, losing it is harmless.
  }
}

// The LRU index is a read-modify-write structure shared by every warm/lookup.
// Concurrent warms (e.g. warmMediaCacheBatch) would otherwise clobber each
// other's entries, so all index mutations run through a single promise chain.
let indexChain: Promise<unknown> = Promise.resolve()

function withIndex<T>(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
  fn: (idx: MediaIndex) => Promise<T> | T,
): Promise<T> {
  const run = indexChain.then(async () => {
    const idx = readIndex(storage)
    const out = await fn(idx)
    writeIndex(storage, idx)
    return out
  })
  // Keep the chain alive even if one task fails; the caller still sees the error.
  indexChain = run.catch(() => undefined)
  return run
}

function cacheKey(assetId: string, variant: MediaVariant): string {
  // One storage key per (asset, variant). The Cache API ignores URL fragments
  // when matching, so the variant must live in the query string; this is a
  // *storage* key only and is never sent to the server. The server ETag is
  // tracked in the LRU index metadata rather than the key, so a re-derived
  // thumbnail simply overwrites the previous bytes under the same key.
  return `/api/v1/vault/assets/${encodeURIComponent(assetId)}/content?variant=${encodeURIComponent(variant)}`
}

/**
 * True when this environment supports the Cache API. Callers may use this to
 * skip warm-up work entirely.
 */
export function isMediaCacheAvailable(opts?: MediaCacheOptions): boolean {
  return resolveCaches(opts) !== null
}

/**
 * Build the request used for both network fetch and cache lookup. The fragment
 * is stripped by the Request constructor (fragments are never sent), so the
 * same URL serves as the cache key while carrying our metadata out of band.
 *
 * `Request` requires an absolute URL; the vault API is same-origin relative,
 * so resolve against the document origin (falling back to a placeholder base
 * in non-DOM environments).
 */
function mediaRequest(key: string, signal?: AbortSignal): Request {
  return new Request(absoluteUrl(key), { signal, credentials: 'same-origin' })
}

function absoluteUrl(url: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url
  let base = 'http://localhost'
  try {
    if (typeof location !== 'undefined' && location.origin && location.origin !== 'null') {
      base = location.origin
    }
  } catch {
    // keep placeholder
  }
  return base + (url.startsWith('/') ? '' : '/') + url
}

async function evictLRU(cache: CacheLike, idx: MediaIndex, maxEntries: number): Promise<void> {
  const keys = Object.keys(idx)
  if (keys.length <= maxEntries) return
  const ordered = keys.sort((a, b) => idx[a].usedAt - idx[b].usedAt)
  const toRemove = ordered.slice(0, keys.length - maxEntries)
  for (const k of toRemove) {
    try {
      await cache.delete(mediaRequest(k))
    } catch {
      // Cache API delete failures are non-fatal.
    }
    delete idx[k]
  }
}

/**
 * Resolve a media URL for an asset. On a cache hit a `blob:` URL is returned
 * immediately (no network). On a miss the caller gets the plain URL and the
 * resource is fetched into the cache in the background if `warm` is true.
 *
 * Never throws; on any failure it falls back to the direct URL.
 */
export async function getCachedMediaUrl(
  assetId: string,
  variant: MediaVariant = 'thumb256',
  opts: MediaCacheOptions & { etag?: string; warm?: boolean; signal?: AbortSignal } = {},
): Promise<CachedMedia> {
  const direct = { url: resolveAssetMediaUrl(assetId, variant), etag: opts.etag, fromCache: false }
  if (variant === 'original') return direct
  const cs = resolveCaches(opts)
  if (!cs) return direct
  const cache = await openCache(cs)
  if (!cache) return direct
  const storage = resolveIndexStorage(opts)
  const key = cacheKey(assetId, variant)
  const now = (opts.now ?? Date.now)()

  try {
    const hit = await cache.match(mediaRequest(key))
    if (hit) {
      // Touch the entry (LRU) inside the critical section and decide staleness
      // against the ETag recorded at warm time.
      const served = await withIndex(storage, async (idx) => {
        const known = idx[key]
        // If the caller already knows a newer ETag than what is cached, the
        // cached bytes are stale for that asset; serve direct and re-warm.
        const stale = Boolean(opts.etag && known?.etag && known.etag !== opts.etag)
        if (stale) return undefined
        idx[key] = { etag: known?.etag ?? opts.etag, usedAt: now, size: Number(hit.headers.get('Content-Length')) || known?.size }
        return known?.etag ?? opts.etag
      })
      if (served !== undefined) {
        const blob = await hit.blob()
        return { url: URL.createObjectURL(blob), etag: served, size: blob.size, fromCache: true }
      }
    }
  } catch {
    // fall through to direct
  }

  if (opts.warm) {
    void warmMediaCache(assetId, variant, opts)
  }
  return direct
}
/**
 * Fetch a media variant into the Cache API, maintaining the bounded LRU index.
 * Resolves with the cached URL on success, or undefined when caching is not
 * possible. Never throws.
 */
export async function warmMediaCache(
  assetId: string,
  variant: MediaVariant = 'thumb256',
  opts: MediaCacheOptions & { etag?: string; signal?: AbortSignal } = {},
): Promise<CachedMedia | undefined> {
  if (variant === 'original') return undefined
  const cs = resolveCaches(opts)
  if (!cs) return undefined
  const cache = await openCache(cs)
  if (!cache) return undefined
  const maxEntries = opts.maxEntries ?? MEDIA_CACHE_MAX_ENTRIES
  const storage = resolveIndexStorage(opts)
  const key = cacheKey(assetId, variant)
  const now = (opts.now ?? Date.now)()
  const fetchImpl = opts.fetchFn ?? fetch

  try {
    const res = await fetchImpl(mediaRequest(resolveAssetMediaUrl(assetId, variant), opts.signal))
    if (!res.ok) return undefined
    const etag = res.headers.get('ETag') ?? opts.etag ?? undefined
    const size = Number(res.headers.get('Content-Length')) || undefined
    const toStore = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers })
    // Network + storage I/O happen outside the index critical section so
    // concurrent warms do not serialise behind each other's downloads.
    await cache.put(mediaRequest(key), toStore)
    await withIndex(storage, async (idx) => {
      idx[key] = { etag, usedAt: now, size }
      await evictLRU(cache, idx, maxEntries)
    })
    const cached = await cache.match(mediaRequest(key))
    if (!cached) return undefined
    const blob = await cached.blob()
    return { url: URL.createObjectURL(blob), etag, size: blob.size, fromCache: true }
  } catch {
    return undefined
  }
}

/**
 * Warm a batch of assets (e.g. the visible page of a grid). Runs with bounded
 * concurrency so a large page does not stampede the network.
 */
export async function warmMediaCacheBatch(
  assets: ReadonlyArray<Pick<AssetDTO, 'id' | 'etag'>>,
  variant: MediaVariant = 'thumb256',
  opts: MediaCacheOptions & { concurrency?: number } = {},
): Promise<void> {
  const cs = resolveCaches(opts)
  if (!cs) return
  const concurrency = Math.max(1, opts.concurrency ?? 4)
  let cursor = 0
  const worker = async () => {
    while (cursor < assets.length) {
      const a = assets[cursor++]
      await warmMediaCache(a.id, variant, { ...opts, etag: a.etag ?? undefined })
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, assets.length) }, worker))
}

/** Drop a single asset from the media cache (e.g. after delete). */
export async function evictMediaCache(assetId: string, variant?: MediaVariant, opts: MediaCacheOptions = {}): Promise<void> {
  const cs = resolveCaches(opts)
  if (!cs) return
  const cache = await openCache(cs)
  if (!cache) return
  const storage = resolveIndexStorage(opts)
  // Keys look like /api/v1/vault/assets/<id>/content?variant=<variant>.
  const prefix = `/api/v1/vault/assets/${encodeURIComponent(assetId)}/content?variant=`
  await withIndex(storage, async (idx) => {
    for (const k of Object.keys(idx)) {
      if (!k.startsWith(prefix)) continue
      if (variant && !k.startsWith(`${prefix}${variant}`)) continue
      try {
        await cache.delete(mediaRequest(k))
      } catch {
        // ignore
      }
      delete idx[k]
    }
  })
}

/** Clear the entire media cache and its index. */
export async function clearMediaCache(opts: MediaCacheOptions = {}): Promise<void> {
  const cs = resolveCaches(opts)
  const storage = resolveIndexStorage(opts)
  try {
    storage?.removeItem(INDEX_KEY)
  } catch {
    // ignore
  }
  if (!cs) return
  try {
    await cs.delete(MEDIA_CACHE_NAME)
  } catch {
    // ignore
  } finally {
    cachedCachePromise = null
    activeCachesRef = null
  }
}

/** Test/diagnostic helper: the current LRU index. */
export async function readMediaCacheIndex(opts: MediaCacheOptions = {}): Promise<MediaIndex> {
  return readIndex(resolveIndexStorage(opts))
}
