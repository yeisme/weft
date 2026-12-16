import { describe, expect, it, vi } from 'vitest'
import { fetchShareResource, MAX_SHARE_CONTENT_BYTES } from './resources'

describe('viewer resource limits', () => {
  it('rejects an oversized declared response before reading it', async () => {
    const read = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'content-length': String(MAX_SHARE_CONTENT_BYTES + 1) }), arrayBuffer: read }))
    await expect(fetchShareResource('./weft/content.weftpack', MAX_SHARE_CONTENT_BYTES)).rejects.toThrow('too large')
    expect(read).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledWith('./weft/content.weftpack', expect.objectContaining({ redirect: 'error' }))
    vi.unstubAllGlobals()
  })

  it('rejects an oversized actual response when length is absent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers(), arrayBuffer: async () => new Uint8Array(MAX_SHARE_CONTENT_BYTES + 1).buffer }))
    await expect(fetchShareResource('./weft/content.weftpack', MAX_SHARE_CONTENT_BYTES)).rejects.toThrow('too large')
    vi.unstubAllGlobals()
  })
})
