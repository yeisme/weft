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
import { readFile, writeFile } from './endpoints/solutions'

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
        headers: { 'Content-Type': 'application/json', ETag: '"rev:abc123"' },
      }),
    )

    const res = await requestWithMeta<{ ok: boolean }>('/api/v1/repos', {
      method: 'POST',
      headers: { 'X-Custom-Header': 'kept' },
      body: { id: 'demo' },
      ifMatch: '"sha256:deadbeef"',
      idempotencyKey: 'idem-1',
    })

    expect(res.data).toEqual({ ok: true })
    expect(res.etag).toBe('"rev:abc123"')

    const [, init] = fetchSpy.mock.calls[0]
    const headers = init?.headers as Headers
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('X-Custom-Header')).toBe('kept')
    expect(headers.get('If-Match')).toBe('"sha256:deadbeef"')
    expect(headers.get('Idempotency-Key')).toBe('idem-1')
    expect(headers.get('X-Weft-Token')).toBe('secret-session-tok')
    expect(init?.credentials).toBe('same-origin')
  })

  it('encodes all path segments and multi-segment relPaths with encodeURIComponent', async () => {
    expect(encodePathSegment('a/b?c#d 1')).toBe('a%2Fb%3Fc%23d%201')
    expect(encodeRelPath('prompts/main en#1.md')).toBe('prompts/main%20en%231.md')

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          rel_path: 'prompts/main.en.md',
          content: '# Hello\n',
          sha256: 'abc',
          etag: '"sha256:abc"',
          read_only: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    await readFile('repo with space', 'img/pkg', 'sol#1', 'prompts/main en.md')
    expect(fetchSpy.mock.calls[0][0]).toBe(
      '/api/v1/repos/repo%20with%20space/solutions/img%2Fpkg/sol%231/files/prompts/main%20en.md',
    )
  })

  it('sends If-Match on writeFile and decodes structured 412 REVISION_CONFLICT envelope', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'REVISION_CONFLICT',
            message: 'ETag mismatch on prompts/main.en.md',
            details: { current: '"sha256:new999"' },
            retryable: false,
          },
        }),
        { status: 412, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    try {
      await writeFile('official', 'image', 'hero-beta', 'prompts/main.en.md', 'hi', '"sha256:old"')
      expect.unreachable('should have thrown WeftAPIError')
    } catch (err) {
      expect(isWeftAPIError(err)).toBe(true)
      const apiErr = err as WeftAPIError
      expect(apiErr.status).toBe(412)
      expect(apiErr.code).toBe('REVISION_CONFLICT')
      expect(apiErr.currentETag).toBe('"sha256:new999"')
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
})
