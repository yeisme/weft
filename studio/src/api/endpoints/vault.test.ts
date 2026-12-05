import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { handleSSEPayload } from '../sse'
import {
  createCollection,
  createLink,
  deleteAsset,
  deleteLink,
  getAsset,
  ingestAsset,
  LARGE_MEDIA_THRESHOLD_BYTES,
  listAssets,
  listCollections,
  listLinks,
  patchAsset,
  requestMediaCap,
  resolveAssetMediaUrl,
  resolveLargeMediaUrl,
  upsertCollectionItem,
} from './vault'

afterEach(() => {
  vi.restoreAllMocks()
})

function mockJsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
  })
}

describe('Vault API client & dual-channel media resolver', () => {
  it('resolves same-origin /media URLs on mygo host for derived thumbs and API content URLs otherwise', () => {
    expect(resolveAssetMediaUrl('ast_01ABC', 'thumb256', 'mygo')).toBe('/media/ast_01ABC/thumb256')
    expect(resolveAssetMediaUrl('ast_01ABC', 'preview1024', 'mygo')).toBe(
      '/media/ast_01ABC/preview1024',
    )
    expect(resolveAssetMediaUrl('ast_01ABC', 'original', 'mygo')).toBe(
      '/api/v1/vault/assets/ast_01ABC/content?variant=original',
    )
    expect(resolveAssetMediaUrl('ast_01ABC', 'thumb256', 'browser')).toBe(
      '/api/v1/vault/assets/ast_01ABC/content?variant=thumb256',
    )
    expect(resolveAssetMediaUrl('ast_01ABC', 'preview1024', 'browser')).toBe(
      '/api/v1/vault/assets/ast_01ABC/content?variant=preview1024',
    )
  })

  it('requests a scoped loopback capability URL for >8 MiB originals and video assets', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        mockJsonResponse({ url: 'http://127.0.0.1:54321/m/signed-cap-token' }),
      )

    const largeUrl = await resolveLargeMediaUrl(
      {
        id: 'ast_big',
        blob: {
          sha256: 'a'.repeat(64),
          size: LARGE_MEDIA_THRESHOLD_BYTES + 1024,
          mime: 'image/png',
          analysis_version: 1,
          created_at: '2026-01-01T00:00:00Z',
        },
      },
      'original',
      'mygo',
    )

    expect(largeUrl).toBe('http://127.0.0.1:54321/m/signed-cap-token')
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/vault/media-cap',
      expect.objectContaining({ method: 'POST' }),
    )

    fetchSpy.mockClear()
    const videoUrl = await resolveLargeMediaUrl(
      {
        id: 'ast_vid',
        blob: {
          sha256: 'b'.repeat(64),
          size: 512_000,
          mime: 'video/mp4',
          analysis_version: 1,
          created_at: '2026-01-01T00:00:00Z',
        },
      },
      'preview1024',
      'mygo',
    )
    expect(videoUrl).toBe('http://127.0.0.1:54321/m/signed-cap-token')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('executes Vault CRUD, multipart ingest, collections, links, and media-cap with If-Match', async () => {
    const calls: Array<{ url: string; method?: string; ifMatch?: string | null; body?: unknown }> =
      []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const headers = new Headers(init?.headers)
      calls.push({
        url,
        method: init?.method,
        ifMatch: headers.get('If-Match'),
        body: init?.body,
      })
      if (init?.method === 'DELETE') {
        return mockJsonResponse(null, 204)
      }
      return mockJsonResponse({ items: [], total: 0, id: 'ast_1', etag: 'W/"2"' }, 200, {
        ETag: 'W/"2"',
      })
    })

    await listAssets({ q: '真肤质', slot: 'head_core', qa: 'approved' })
    await getAsset('ast_1')
    await ingestAsset({
      file: new Blob(['png-bytes'], { type: 'image/png' }),
      filename: '/Users/secret/path/head.png',
      slot: 'head_core',
      source_label: '/Users/secret/path',
    })
    await patchAsset('ast_1', { qa_status: 'approved' }, 'W/"1"')
    await deleteAsset('ast_1', 'W/"2"')
    await listCollections({ kind: 'subject_kit' })
    await createCollection({ kind: 'subject_kit', name: 'hero-kit' })
    await upsertCollectionItem('col_1', { asset_id: 'ast_1', position: 1, binding_role: 'identity_source' })
    await listLinks({ repo_id: 'official', purpose: 'cover' })
    await createLink({
      asset_id: 'ast_1',
      repo_id: 'official',
      solution_ref: 'promptrepo://official/image/demo@1.0.0-beta.1',
      role: 'main',
      locale: 'en',
      purpose: 'cover',
    })
    await deleteLink('lnk_1')
    await requestMediaCap('ast_1', 'original')

    expect(calls[0].url).toContain('/api/v1/vault/assets?')
    expect(calls[0].url).toContain('slot=head_core')
    expect(calls[0].url).toContain('qa=approved')
    expect(calls[1].url).toBe('/api/v1/vault/assets/ast_1')

    // Ingest strips any path separators from filename and source_label, AND
    // appends all metadata fields BEFORE `file` for streaming multipart ingest!
    expect(calls[2].url).toBe('/api/v1/vault/assets:ingest')
    expect(calls[2].body).toBeInstanceOf(FormData)
    const form = calls[2].body as FormData
    const formKeys = Array.from(form.keys())
    expect(formKeys[formKeys.length - 1]).toBe('file')
    expect(formKeys.indexOf('source_label')).toBeLessThan(formKeys.indexOf('file'))
    expect(formKeys.indexOf('slot')).toBeLessThan(formKeys.indexOf('file'))
    expect(form.get('source_label')).toBe('upload')
    expect((form.get('file') as File).name).toBe('head.png')

    expect(calls[3].method).toBe('PATCH')
    expect(calls[3].ifMatch).toBe('W/"1"')
    expect(calls[4].method).toBe('DELETE')
    expect(calls[4].ifMatch).toBe('W/"2"')
    expect(calls[5].url).toBe('/api/v1/vault/collections?kind=subject_kit')
    expect(calls[6].method).toBe('POST')
    expect(calls[7].url).toBe('/api/v1/vault/collections/col_1/items')
    expect(calls[7].method).toBe('PUT')
    expect(calls[8].url).toBe('/api/v1/vault/links?repo_id=official&purpose=cover')
    expect(calls[9].url).toBe('/api/v1/vault/links')
    expect(calls[10].url).toBe('/api/v1/vault/links/lnk_1')
    expect(calls[11].url).toBe('/api/v1/vault/media-cap')
  })

  it('invalidates vault queries on vault.asset SSE event', () => {
    const qc = createStudioQueryClient()
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries')

    handleSSEPayload(
      'vault.asset',
      JSON.stringify({ op: 'analyzed', asset_id: 'ast_42', revision: 2 }),
      qc,
    )

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.vaultAssetsAll })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.vaultAsset('ast_42') })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.vaultLinksAll })
  })
})
