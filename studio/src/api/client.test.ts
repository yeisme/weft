import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  encodePathSegment,
  encodeRelPath,
  isWeftAPIError,
  request,
  requestWithMeta,
  setSessionToken,
  WeftAPIError,
} from './client'
import { patchAsset } from './endpoints/vault'

describe('api/client', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    setSessionToken(null)
  })

  it('merges headers without clobbering Content-Type or custom headers', async () => {
    setSessionToken('secret-session-tok')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ETag: 'W/"2"' },
      }),
    )

    const res = await requestWithMeta<{ ok: boolean }>('/api/v1/projects', {
      method: 'POST',
      headers: { 'X-Custom-Header': 'kept' },
      body: { title: 'UI Kit' },
      ifMatch: 'W/"1"',
      idempotencyKey: 'idem-1',
    })

    expect(res.data).toEqual({ ok: true })
    expect(res.etag).toBe('W/"2"')

    const [, init] = fetchSpy.mock.calls[0]
    const headers = init?.headers as Headers
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('X-Custom-Header')).toBe('kept')
    expect(headers.get('If-Match')).toBe('W/"1"')
    expect(headers.get('Idempotency-Key')).toBe('idem-1')
    expect(headers.get('X-Weft-Token')).toBe('secret-session-tok')
    expect(init?.credentials).toBe('same-origin')
  })

  it('encodes path segments and decodes 412 REVISION_CONFLICT envelope on patchAsset', async () => {
    expect(encodePathSegment('a/b?c#d 1')).toBe('a%2Fb%3Fc%23d%201')
    expect(encodeRelPath('docs/spec v1.md')).toBe('docs/spec%20v1.md')

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'REVISION_CONFLICT',
            message: 'ETag mismatch on ast_01',
            details: { current: 'W/"5"' },
            retryable: false,
          },
        }),
        { status: 412, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    try {
      await patchAsset('ast_01', { title: 'Updated' }, 'W/"1"')
      expect.unreachable('should have thrown WeftAPIError')
    } catch (err) {
      expect(isWeftAPIError(err)).toBe(true)
      const apiErr = err as WeftAPIError
      expect(apiErr.status).toBe(412)
      expect(apiErr.code).toBe('REVISION_CONFLICT')
      expect(apiErr.currentETag).toBe('W/"5"')
      expect(apiErr.retryable).toBe(false)
    }
  })

  it('forwards AbortController signal cleanly', async () => {
    const controller = new AbortController()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    })

    const promise = request('/api/v1/health', { signal: controller.signal })
    controller.abort()

    await expect(promise).rejects.toThrow('Aborted')
    expect(fetchSpy.mock.calls[0][1]?.signal).toBe(controller.signal)
  })

  it('requests and unwraps the Studio v2 response envelope while preserving metadata', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ data: { ok: true }, meta: { api: 1, request_id: 'req-123' } }),
        { status: 200, headers: { 'Content-Type': 'application/vnd.weft.studio.v2+json' } },
      ),
    )

    const result = await requestWithMeta<{ ok: boolean }>('/api/v1/health')

    expect(result.data).toEqual({ ok: true })
    expect(result.meta).toEqual({ api: 1, request_id: 'req-123' })
    const headers = fetchSpy.mock.calls[0][1]?.headers as Headers
    expect(headers.get('Accept')).toBe('application/vnd.weft.studio.v2+json')
  })
})
