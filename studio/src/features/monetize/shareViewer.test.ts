import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { extractSharePack, fetchShareArchive, MAX_SHARE_ARCHIVE_BYTES, openSealedShare } from './shareViewer'

const fileFrom = (bytes: Uint8Array, name: string) => new File([bytes.slice().buffer as ArrayBuffer], name)

describe('openSealedShare', () => {
  it('fetches only HTTPS archives', async () => {
    await expect(fetchShareArchive('http://example.test/share.weftpack')).rejects.toThrow('HTTPS')
    await expect(fetchShareArchive('https://user:pass@example.test/share.weftpack')).rejects.toThrow('credentials')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array([80, 75]), { status: 200, headers: { 'Content-Type': 'application/zip' } }))
    const file = await fetchShareArchive('https://example.test/share.weftpack')
    expect(file.name).toBe('share.weftpack')
    expect(fetchSpy).toHaveBeenCalledWith('https://example.test/share.weftpack', expect.objectContaining({ redirect: 'error', credentials: 'omit' }))
    vi.restoreAllMocks()
  })
  it('rejects an archive without sealed metadata', async () => {
    const zip = new JSZip()
    zip.file('weft/site.json', JSON.stringify({ schema: 'weft.site.v3' }))
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    await expect(openSealedShare(fileFrom(bytes, 'broken.weftpack'), '0000')).rejects.toThrow()
  })

  it('rejects oversized local archives before parsing', async () => {
    const oversized = new File([new Uint8Array(MAX_SHARE_ARCHIVE_BYTES + 1)], 'oversized.weftpack')
    await expect(extractSharePack(oversized)).rejects.toThrow('too large')
  })

  it('rejects tampered sealed site metadata before decryption', async () => {
    const zip = new JSZip()
    zip.file('weft/site.json', JSON.stringify({ schema: 'weft.site.v3', pack_id: '00'.repeat(16), visibility: 'public', version: 1 }))
    zip.file('weft/sealed/keys.json', JSON.stringify({ schema: 'weft.keys.v3', pack_id: '00'.repeat(16), version: 1, entries: [] }))
    zip.file('weft/sealed/content.enc', new Uint8Array(28))
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    await expect(openSealedShare(fileFrom(bytes, 'tampered.weftpack'), '0000')).rejects.toThrow('Invalid share metadata')
  })

  it('rejects a malformed recipient code before attempting decryption', async () => {
    const zip = new JSZip()
    zip.file('weft/site.json', JSON.stringify({ schema: 'weft.site.v3', pack_id: '00'.repeat(16), visibility: 'sealed', version: 1 }))
    zip.file('weft/sealed/keys.json', JSON.stringify({ schema: 'weft.keys.v3', pack_id: '00'.repeat(16), version: 1, entries: [] }))
    zip.file('weft/sealed/content.enc', new Uint8Array([0]))
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    await expect(openSealedShare(fileFrom(bytes, 'sealed.weftpack'), 'bad')).rejects.toThrow('Invalid share code')
  })
})
