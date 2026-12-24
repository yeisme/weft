import { QueryClient, type QueryClientConfig } from '@tanstack/react-query'
import { isWeftAPIError } from '../api/client'
import type { ListAssetsParams } from '../api/endpoints/vault'

export const queryKeys = {
  health: ['health'] as const,
  authStatus: ['authStatus'] as const,
  mcpStatus: ['mcpStatus'] as const,
  vaultAssetsAll: ['vaultAssets'] as const,
  vaultAssets: (params?: ListAssetsParams) => ['vaultAssets', params ?? {}] as const,
  /** The same lists, loaded page by page (`useAssetPages`). Their data has another shape, so they need a key of their own. */
  vaultAssetPages: (params?: ListAssetsParams) => ['vaultAssets', 'pages', params ?? {}] as const,
  vaultAsset: (assetId: string) => ['vaultAsset', assetId] as const,
  vaultFacets: ['vaultFacets'] as const,
  vaultCollectionsAll: ['vaultCollections'] as const,
  vaultCollections: (kind?: string) => ['vaultCollections', kind ?? 'all'] as const,
  tags: ['tags'] as const,
  projectsAll: ['projects'] as const,
  projects: (stage?: string) => ['projects', stage ?? 'all'] as const,
  project: (id: string) => ['project', id] as const,
  projectPackAudit: (id: string) => ['projects', id, 'pack-audit'] as const,
  changes: ['changes'] as const,
  insights: ['insights'] as const,
  providers: ['providers'] as const,
  skills: ['skills'] as const,
  skillRunsAll: ['skillRuns'] as const,
  skillRuns: (skillId?: string) => ['skillRuns', skillId ?? 'all'] as const,
}

// --- M19 Wave 2B · localStorage persistence for read-safe "summary" queries ----
//
// A cold start used to render empty rails, an empty tag strip and an empty
// project list until four separate requests landed. These four queries are
// small, read-safe and identical for every user of this vault, so we persist
// their last good value to localStorage and hydrate it on the next boot. The
// data is treated as *stale the moment it is hydrated* (staleTime is reset),
// so TanStack still revalidates in the background: the user sees the previous
// session immediately and the fresh value silently replaces it.
//
// Design constraints:
//   * Opt-in. `createStudioQueryClient()` without options stays ephemeral so
//     the ~40 existing test suites that build a client never share state via
//     jsdom's single localStorage. Only the app singleton opts in.
//   * Never throws. Private browsing, quota errors and disabled storage are
//     all silently downgraded to "no persistence".
//   * Bounded. A max entry count and a max serialized byte size guard against
//     unbounded growth; oldest entries are dropped first.
//   * Only read-safe keys are ever written. Anything keyed by id, auth,
//     telemetry or user-private data is excluded by an allow-list.

export const QUERY_CACHE_STORAGE_KEY = 'weft-query-cache:v1'

/** Max age for a persisted entry before hydration ignores it. Default 7 days. */
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
/** Upper bound on persisted entries; oldest are evicted beyond this. */
const DEFAULT_MAX_ENTRIES = 64
/** Upper bound on the serialized payload; the oldest entries are dropped first. */
const DEFAULT_MAX_BYTES = 512 * 1024
/** Debounce window for writes so a burst of invalidations costs one write. */
const DEFAULT_WRITE_DEBOUNCE_MS = 400

/** Root query-key segments whose data is safe to persist across sessions. */
export const PERSISTED_QUERY_ROOTS: readonly string[] = ['vaultFacets', 'tags', 'projects', 'insights']

interface PersistedEntry {
  /** JSON.stringify of the query data. */
  data: string
  /** Unix ms when the entry was written. */
  t: number
}

type PersistedShape = Record<string, PersistedEntry>

export interface QueryCachePersistenceOptions {
  /** Storage to use; defaults to window.localStorage when available. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  maxAgeMs?: number
  maxEntries?: number
  maxBytes?: number
  debounceMs?: number
  now?: () => number
  setTimeoutFn?: typeof setTimeout
  clearTimeoutFn?: typeof clearTimeout
}

export interface StudioQueryClientOptions extends QueryClientConfig {
  /**
   * Persist read-safe queries to localStorage. Off by default so tests and
   * ephemeral clients remain deterministic; the app singleton turns it on.
   */
  persist?: boolean
  persistence?: QueryCachePersistenceOptions
}

function stableKey(queryKey: readonly unknown[]): string {
  // Keys are arrays of strings/objects; a canonical JSON keeps them comparable
  // across sessions regardless of object key ordering.
  try {
    return JSON.stringify(queryKey, (_k, v) => {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        return Object.keys(v as Record<string, unknown>)
          .sort()
          .reduce<Record<string, unknown>>((acc, k) => {
            acc[k] = (v as Record<string, unknown>)[k]
            return acc
          }, {})
      }
      return v
    })
  } catch {
    return ''
  }
}

function isPersistableKey(queryKey: readonly unknown[]): boolean {
  const root = queryKey[0]
  return typeof root === 'string' && PERSISTED_QUERY_ROOTS.includes(root)
}

function safeStorage(
  storage?: QueryCachePersistenceOptions['storage'],
): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  if (storage !== undefined) return storage
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    // Probe: Safari private mode exposes localStorage but throws on setItem.
    const probe = '__weft_probe__'
    window.localStorage.setItem(probe, '1')
    window.localStorage.removeItem(probe)
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Read and validate the persisted payload. Corruption of any kind (bad JSON,
 * wrong shape, non-object entries, future schema versions) yields an empty
 * object rather than a throw, so a damaged cache can never break boot.
 */
export function readPersistedQueryCache(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  opts: QueryCachePersistenceOptions = {},
): { entries: PersistedShape; corrupted: boolean } {
  const maxAgeMs = opts.maxAgeMs ?? DEFAULT_MAX_AGE_MS
  const now = (opts.now ?? Date.now)()
  let raw: string | null
  try {
    raw = storage.getItem(QUERY_CACHE_STORAGE_KEY)
  } catch {
    return { entries: {}, corrupted: true }
  }
  if (!raw) return { entries: {}, corrupted: false }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { entries: {}, corrupted: true }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { entries: {}, corrupted: true }
  }
  const envelope = parsed as { v?: unknown; entries?: unknown }
  if (envelope.v !== 1 || !envelope.entries || typeof envelope.entries !== 'object' || Array.isArray(envelope.entries)) {
    return { entries: {}, corrupted: true }
  }
  const entries: PersistedShape = {}
  let corrupted = false
  for (const [key, value] of Object.entries(envelope.entries as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || typeof (value as PersistedEntry).data !== 'string') {
      corrupted = true
      continue
    }
    const entry = value as PersistedEntry
    if (typeof entry.t !== 'number' || now - entry.t > maxAgeMs) continue
    entries[key] = entry
  }
  return { entries, corrupted }
}

function serializeEntries(entries: PersistedShape, maxBytes: number): string {
  // Newest-first so eviction drops the oldest.
  const keys = Object.keys(entries).sort((a, b) => entries[b].t - entries[a].t)
  const kept: PersistedShape = {}
  let bytes = 0
  for (const key of keys) {
    const size = key.length + entries[key].data.length
    if (bytes + size > maxBytes && Object.keys(kept).length > 0) break
    kept[key] = entries[key]
    bytes += size
  }
  return JSON.stringify({ v: 1, entries: kept })
}

/**
 * Hydrate persisted read-safe queries into a client. Existing in-memory data
 * always wins (hydration never overwrites a live value). Returns the number of
 * queries restored.
 */
export function hydrateQueryCache(client: QueryClient, opts: QueryCachePersistenceOptions = {}): number {
  const storage = safeStorage(opts.storage)
  if (!storage) return 0
  const { entries } = readPersistedQueryCache(storage, opts)
  let restored = 0
  for (const [key, entry] of Object.entries(entries)) {
    let queryKey: unknown
    try {
      queryKey = JSON.parse(key)
    } catch {
      continue
    }
    if (!Array.isArray(queryKey) || !isPersistableKey(queryKey)) continue
    try {
      const data: unknown = JSON.parse(entry.data)
      const existing = client.getQueryData(queryKey)
      if (existing !== undefined) continue
      client.setQueryData(queryKey, data)
      // setQueryData always stamps updatedAt = now, so the hydrated value would
      // otherwise look fresh for staleTime and skip the first-mount revalidation.
      // Marking it invalidated makes the first observer refetch in the
      // background while the cached value paints instantly (stale-while-
      // revalidate). It is a no-op until something actually observes the query.
      void client.invalidateQueries({ queryKey, refetchType: 'none' })
      restored++
    } catch {
      // A single bad entry must not abort the rest.
    }
  }
  // Drop anything we refused to load so the next write starts clean.
  return restored
}

/**
 * Subscribe to cache updates and persist read-safe queries with a debounced
 * write. Returns an unsubscribe function.
 */
export function persistQueryCache(client: QueryClient, opts: QueryCachePersistenceOptions = {}): () => void {
  const storage = safeStorage(opts.storage)
  if (!storage) return () => {}
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES
  const debounceMs = opts.debounceMs ?? DEFAULT_WRITE_DEBOUNCE_MS
  const now = opts.now ?? Date.now
  const setT = opts.setTimeoutFn ?? setTimeout
  const clearT = opts.clearTimeoutFn ?? clearTimeout

  const { entries } = readPersistedQueryCache(storage, opts)
  const pending: PersistedShape = entries
  let timer: ReturnType<typeof setTimeout> | null = null

  const flush = () => {
    timer = null
    // Enforce the entry cap, newest-first.
    const keys = Object.keys(pending).sort((a, b) => pending[b].t - pending[a].t)
    const capped: PersistedShape = {}
    for (const key of keys.slice(0, maxEntries)) capped[key] = pending[key]
    for (const k of keys.slice(maxEntries)) delete pending[k]
    try {
      storage.setItem(QUERY_CACHE_STORAGE_KEY, serializeEntries(capped, maxBytes))
    } catch {
      // Quota exceeded or storage revoked: persistence is best-effort.
    }
  }

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    const query = event.query
    if (!isPersistableKey(query.queryKey)) return
    // Only persist successful data. Errors are never written, and a query
    // that transitions to an error leaves its previous good value intact.
    if (query.state.status !== 'success' || query.state.data === undefined) return
    const key = stableKey(query.queryKey)
    if (!key) return
    try {
      pending[key] = { data: JSON.stringify(query.state.data), t: now() }
    } catch {
      return
    }
    if (timer) clearT(timer)
    timer = setT(flush, debounceMs)
  })

  return () => {
    if (timer) clearT(timer)
    unsubscribe()
  }
}

// Cleanup handles for persisted clients, keyed weakly so a garbage-collected
// client releases its subscriber without any explicit teardown.
const persistenceCleanups = new WeakMap<QueryClient, () => void>()

/** Stop a persisted client from writing further (e.g. on logout). Idempotent. */
export function disposeQueryCachePersistence(client: QueryClient): void {
  const stop = persistenceCleanups.get(client)
  if (stop) {
    stop()
    persistenceCleanups.delete(client)
  }
}

export function createStudioQueryClient(options: StudioQueryClientOptions = {}): QueryClient {
  const { persist, persistence, ...config } = options
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (failureCount >= 2) return false
          if (isWeftAPIError(error)) return error.retryable
          return false
        },
      },
      mutations: {
        retry: false,
      },
    },
    ...config,
  })
  if (persist) {
    hydrateQueryCache(client, persistence)
    persistenceCleanups.set(client, persistQueryCache(client, persistence))
  }
  return client
}

export const queryClient = createStudioQueryClient({ persist: true })
