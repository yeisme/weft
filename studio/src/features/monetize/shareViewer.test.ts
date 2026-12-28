import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { extractSharePack, fetchShareArchive, MAX_SHARE_ARCHIVE_BYTES, openSealedShare } from './shareViewer'

const fileFrom = (bytes: Uint8Array, name: string) => new File([bytes.slice().buffer as ArrayBuffer], name)

const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]))
const utf8 = (text: string) => new TextEncoder().encode(text)
const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer

/** The layout of internal/httpapi/share_export.go with the derivations of internal/share/crypto.go. */
async function sealLikeTheDaemon(code: Uint8Array, content: Uint8Array): Promise<File> {
  const packId = new Uint8Array(16).fill(0xab)
  const version = new Uint8Array([0, 0, 0, 1])
  const derive = async (secret: Uint8Array, salt: Uint8Array, info: string) => {
    const key = await crypto.subtle.importKey('raw', buffer(secret), 'HKDF', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: buffer(salt), info: buffer(utf8(info)) }, key, 256)
    return crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt'])
  }
  const seal = async (key: CryptoKey, label: string, plain: Uint8Array) => {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buffer(iv), additionalData: buffer(join(utf8(label), packId, version)) }, key, buffer(plain))
    return join(iv, new Uint8Array(sealed))
  }
  const cek = crypto.getRandomValues(new Uint8Array(32))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer(join(utf8('weft.v3.code-id'), new Uint8Array([0]), code))))
  const codeId = [...digest.slice(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  const wrapped = btoa(String.fromCharCode(...await seal(await derive(code, packId, 'weft.v3.kek'), 'weft.v3.wrap', cek))).replace(/\+/g, '-').replace(/\//g, '_')
  const hexId = 'ab'.repeat(16)
  const zip = new JSZip()
  zip.file('weft/site.json', JSON.stringify({ schema: 'weft.site.v3', pack_id: hexId, visibility: 'sealed', version: 1 }))
  zip.file('weft/sealed/keys.json', JSON.stringify({ schema: 'weft.keys.v3', pack_id: hexId, version: 1, entries: [{ code_id: codeId, wrapped }] }))
  zip.file('weft/sealed/content.enc', await seal(await derive(cek, new Uint8Array(), 'weft.v3.content'), 'weft.v3.content', content))
  return fileFrom(await zip.generateAsync({ type: 'uint8array' }), 'sealed.weftpack')
}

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

  it('opens what the daemon seals: an unpadded wrapped key, and a code typed by hand', async () => {
    const content = new TextEncoder().encode('PK pack bytes')
    const file = await sealLikeTheDaemon(new Uint8Array(16), content)
    // Sixteen zero bytes, typed with the letter O, in lower case, with and without the hyphens.
    const opened = await openSealedShare(file, 'oooo-oooo-0000-0000-0000-0000-00')
    expect([...new Uint8Array(await opened.arrayBuffer())]).toEqual([...content])
    await expect(openSealedShare(file, '7ZZZZZZZZZZZZZZZZZZZZZZZZZ')).rejects.toThrow('Invalid or revoked share code')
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
