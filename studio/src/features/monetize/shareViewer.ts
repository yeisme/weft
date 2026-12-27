import JSZip from 'jszip'

export const MAX_SHARE_ARCHIVE_BYTES = 128 * 1024 * 1024

export interface ShareTeaser {
  title?: string
  summary?: string
  visibility?: string
}

function hexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function parseCode(value: string): Uint8Array {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  const normalized = value.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0')
  if (normalized.length !== 26) throw new Error('Invalid share code')
  const out = new Uint8Array(16)
  for (let i = 0; i < normalized.length; i++) {
    const digit = alphabet.indexOf(normalized[i]!)
    if (digit < 0 || (i === 0 && digit > 7)) throw new Error('Invalid share code')
    for (let j = 0; j < 5; j++) {
      const bit = i * 5 + j - 2
      if (bit >= 0 && (digit & (1 << (4 - j))) !== 0) out[Math.floor(bit / 8)]! |= 1 << (7 - (bit % 8))
    }
  }
  return out
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) { out.set(part, offset); offset += part.length }
  return out
}
function bufferSource(bytes: Uint8Array): ArrayBuffer { return bytes.slice().buffer as ArrayBuffer }

function versionBytes(version: number): Uint8Array {
  return new Uint8Array([(version >>> 24) & 255, (version >>> 16) & 255, (version >>> 8) & 255, version & 255])
}

type ShareSite = { schema: string; pack_id: string; visibility: string; version: number }
function readSite(raw: string): ShareSite {
  const site = JSON.parse(raw) as Partial<ShareSite>
  if (site.schema !== 'weft.site.v3' || site.visibility !== 'sealed' || typeof site.pack_id !== 'string' || !/^[0-9a-f]{32}$/i.test(site.pack_id) || typeof site.version !== 'number' || !Number.isInteger(site.version) || site.version < 1) {
    throw new Error('Invalid share metadata')
  }
  return site as ShareSite
}

async function hkdf(secret: Uint8Array, salt: Uint8Array, info: string, length: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', bufferSource(secret), 'HKDF', false, ['deriveBits'])
  return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: bufferSource(salt), info: new TextEncoder().encode(info) }, key, length * 8)
}

export async function openSealedShare(file: File, code: string): Promise<Blob> {
  if (file.size > MAX_SHARE_ARCHIVE_BYTES) throw new Error('Share archive is too large')
  const archive = await JSZip.loadAsync(await file.arrayBuffer())
  const siteFile = archive.file('weft/site.json')
  const keysFile = archive.file('weft/sealed/keys.json')
  const encryptedFile = archive.file('weft/sealed/content.enc')
  if (!siteFile || !keysFile || !encryptedFile) throw new Error('Invalid sealed share archive')
  const site = readSite(await siteFile.async('text'))
  const keys = JSON.parse(await keysFile.async('text')) as { schema?: string; pack_id?: string; version?: number; entries?: Array<{ code_id: string; wrapped: string }> }
  if (keys.schema !== 'weft.keys.v3' || keys.pack_id !== site.pack_id || keys.version !== site.version || !Array.isArray(keys.entries)) throw new Error('Invalid share key metadata')
  const codeBytes = parseCode(code)
  const digest = await crypto.subtle.digest('SHA-256', bufferSource(concat(new TextEncoder().encode('weft.v3.code-id'), new Uint8Array([0]), codeBytes)))
  const codeId = [...new Uint8Array(digest).slice(0, 8)].map((value) => value.toString(16).padStart(2, '0')).join('')
  const entry = keys.entries.find((item) => item.code_id === codeId && typeof item.wrapped === 'string')
  if (!entry) throw new Error('Invalid or revoked share code')
  // The daemon writes it without padding, and 60 bytes need none: `atob` refuses padding that does not belong.
  const wrapped = Uint8Array.from(atob(entry.wrapped.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))
  const packId = hexBytes(site.pack_id)
  const kek = await hkdf(codeBytes, packId, 'weft.v3.kek', 32)
  const wrapKey = await crypto.subtle.importKey('raw', kek, 'AES-GCM', false, ['decrypt'])
  const wrapAAD = concat(new TextEncoder().encode('weft.v3.wrap'), packId, versionBytes(site.version))
  const cek = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bufferSource(wrapped.slice(0, 12)), additionalData: bufferSource(wrapAAD) }, wrapKey, bufferSource(wrapped.slice(12))))
  const contentKey = await hkdf(cek, new Uint8Array(), 'weft.v3.content', 32)
  const decryptKey = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['decrypt'])
  const encrypted = await encryptedFile.async('uint8array')
  if (encrypted.length < 28) throw new Error('Invalid sealed share payload')
  const contentAAD = concat(new TextEncoder().encode('weft.v3.content'), packId, versionBytes(site.version))
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bufferSource(encrypted.slice(0, 12)), additionalData: bufferSource(contentAAD) }, decryptKey, bufferSource(encrypted.slice(12)))
  return new Blob([plaintext], { type: 'application/zip' })
}

export async function extractSharePack(file: File, code = ''): Promise<File> {
  if (file.size > MAX_SHARE_ARCHIVE_BYTES) throw new Error('Share archive is too large')
  const archive = await JSZip.loadAsync(await file.arrayBuffer())
  const plain = archive.file('weft/content.weftpack')
  if (plain) {
    const siteFile = archive.file('weft/site.json')
    if (!siteFile) throw new Error('Invalid share metadata')
    const site = JSON.parse(await siteFile.async('text')) as Partial<ShareSite>
    if (site.schema !== 'weft.site.v3' || (site.visibility !== 'public' && site.visibility !== 'unlisted')) throw new Error('Invalid share metadata')
    const bytes = await plain.async('uint8array')
    return new File([bytes.slice().buffer], `${file.name.replace(/\.(zip|weftpack)$/i, '')}.weftpack`, { type: 'application/zip' })
  }
  if (!code.trim()) throw new Error('A recipient code is required for this share')
  const decrypted = await openSealedShare(file, code)
  return new File([await decrypted.arrayBuffer()], `${file.name.replace(/\.(zip|weftpack)$/i, '')}.weftpack`, { type: 'application/zip' })
}

export async function inspectShareTeaser(file: File): Promise<ShareTeaser> {
  const archive = await JSZip.loadAsync(await file.arrayBuffer())
  const siteFile = archive.file('weft/site.json')
  if (!siteFile) throw new Error('Invalid share metadata')
  const site = JSON.parse(await siteFile.async('text')) as { visibility?: string; teaser?: { title?: Record<string, string>; summary?: Record<string, string> } }
  const title = site.teaser?.title?.['en'] || site.teaser?.title?.['zh-CN']
  const summary = site.teaser?.summary?.['en'] || site.teaser?.summary?.['zh-CN']
  return { title, summary, visibility: site.visibility }
}

export async function fetchShareArchive(rawUrl: string, signal?: AbortSignal): Promise<File> {
  let url: URL
  try { url = new URL(rawUrl.trim()) } catch { throw new Error('Share URL must be valid HTTPS') }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Share URL must use HTTPS without embedded credentials')
  const response = await fetch(url.toString(), { credentials: 'omit', mode: 'cors', redirect: 'error', signal })
  if (!response.ok) throw new Error(`Share download failed (HTTP ${response.status})`)
  const declaredLength = Number(response.headers.get('content-length') ?? 0)
  if (declaredLength > MAX_SHARE_ARCHIVE_BYTES) throw new Error('Share archive is too large')
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength > MAX_SHARE_ARCHIVE_BYTES) throw new Error('Share archive is too large')
  return new File([bytes], url.pathname.split('/').pop() || 'share.weftpack', { type: response.headers.get('content-type') || 'application/zip' })
}
