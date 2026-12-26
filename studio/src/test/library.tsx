/**
 * What the library tests share: things to put in the library, and a stand-in for the daemon that answers in the shape the real
 * one uses. An address that is not named gets an empty list, which is not the shape of every answer, so the ones the library
 * reads as more than a list are spelled out.
 */
import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import type { AssetDTO, BlobDTO, CollectionDTO, VaultFacetsResponse } from '../api/types.gen'

export const NOW = '2026-12-20T08:00:00Z'

export function blob(over: Partial<BlobDTO> = {}): BlobDTO {
  return { sha256: 'a'.repeat(64), size: 2048, mime: 'image/png', media_kind: 'image', width: 1600, height: 1000, created_at: NOW, ...over }
}

export function asset(id: string, over: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id, blob_sha256: 'a'.repeat(64), title: id, stage: 'curated', rating: 0, source_type: 'local', rights: 'internal',
    sensitivity: 'normal', qa_status: 'approved', revision: 1, etag: 'W/"1"', created_at: NOW, updated_at: NOW, tags: [],
    blob: blob(), ...over,
  }
}

export function folder(id: string, name: string, over: Partial<CollectionDTO> = {}): CollectionDTO {
  return { id, kind: 'folder', name, item_count: 0, revision: 1, created_at: NOW, updated_at: NOW, ...over }
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

export interface Call {
  method: string
  url: string
  body?: any // eslint-disable-line @typescript-eslint/no-explicit-any -- each test knows what it sent
}

export interface DaemonOptions {
  assets?: AssetDTO[]
  folders?: CollectionDTO[]
  facets?: Partial<VaultFacetsResponse>
  /** Answers first. Give nothing back to let the usual answer go out. */
  answer?: (call: Call) => Response | Promise<Response> | undefined
}

/** The daemon. `calls` is everything it was asked, `writes()` everything that would have changed something. */
export function daemon({ assets = [], folders = [], facets = {}, answer }: DaemonOptions = {}) {
  const calls: Call[] = []
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const call: Call = { method, url, body: typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : init?.body }
    calls.push(call)
    const own = await answer?.(call)
    if (own) return own
    const path = url.split('?')[0]
    if (path === '/api/v1/auth/status') return json({ auth_required: false, authenticated: true, readonly_mode: false })
    if (path === '/api/v1/research/settings') return json({ auto: false, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 5, max_minutes: 5 }, effective: { agent_id: '', name: '', usable: false, search: 'none' }, choices: [] })
    if (path === '/api/v1/vault/facets') {
      return json({ total: assets.length, untagged_count: 0, by_stage: {}, by_media_kind: {}, by_source_type: {}, by_aspect: {}, by_qa: {}, tags: [], top_colors: [], smart_folder_counts: {}, ...facets })
    }
    if (path === '/api/v1/vault/summary') {
      return json({ total: assets.length, size_bytes: 0, kinds: [], formats: [], tags: [], sites: [], colors: [], untagged: 0, preview_asset_ids: [] })
    }
    if (path === '/api/v1/vault/trash') return json({ items: [], folders: [], total: 0, entry_count: 0, asset_count: 0, folder_count: 0, frees_bytes: 0, auto_clear_days: 0 })
    if (path === '/api/v1/vault/collections' && method === 'GET') return json({ items: folders })
    if (path === '/api/v1/vault/assets') {
      const inside = new URL(url, 'http://weft').searchParams.get('collection_id')
      const items = inside ? assets.filter((one) => one.collection_ids?.includes(inside)) : assets
      return json({ items, total: items.length, query_ms: 1 })
    }
    const one = path.match(/^\/api\/v1\/vault\/assets\/([^/:]+)$/)
    if (one && method === 'GET') {
      const found = assets.find((item) => item.id === decodeURIComponent(one[1]))
      return found ? json(found) : json({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
    }
    return json({ items: [] })
  })
  return { calls, spy, writes: () => calls.filter((call) => call.method !== 'GET') }
}

export function testClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
}

/** The address bar, for tests that press something that goes somewhere. */
export function Address() {
  const { pathname, search } = useLocation()
  return <output data-testid="address">{pathname + search}</output>
}

/** Draws one part of Studio at an address, with what every part needs around it. */
export function renderAt(at: string, ui: ReactElement, client = testClient()) {
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[at]}>
          {ui}
          <Address />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  }
}
