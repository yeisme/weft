import JSZip from 'jszip'

const encoder = new TextEncoder()
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const bytes = (value: Uint8Array): ArrayBuffer => value.slice().buffer as ArrayBuffer
const concat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let offset = 0; for (const part of parts) { out.set(part, offset); offset += part.length }; return out }
const hex = (value: string) => Uint8Array.from(value.match(/.{2}/g) ?? [], (part) => Number.parseInt(part, 16))
const u32 = (value: number) => new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255])
const u64 = (value: number) => {
  let current = BigInt(value)
  const out = new Uint8Array(8)
  for (let index = 7; index >= 0; index--) {
    out[index] = Number(current & 0xffn)
    current >>= 8n
  }
  return out
}

export function parseShareCode(value: string) {
  const normalized = value.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0')
  if (normalized.length !== 26) throw new Error('Invalid share code')
  const out = new Uint8Array(16)
  for (let i = 0; i < normalized.length; i++) { const digit = alphabet.indexOf(normalized[i]!); if (digit < 0 || (i === 0 && digit > 7)) throw new Error('Invalid share code'); for (let bit = 0; bit < 5; bit++) { const index = i * 5 + bit - 2; if (index >= 0 && (digit & (1 << (4 - bit))) !== 0) out[Math.floor(index / 8)]! |= 1 << (7 - (index % 8)) } }
  return out
}
async function hkdf(secret: Uint8Array, salt: Uint8Array, info: string, length: number) { const key = await crypto.subtle.importKey('raw', bytes(secret), 'HKDF', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: bytes(salt), info: encoder.encode(info) }, key, length * 8)) }
function base64(value: string) { const normalized = value.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), (char) => char.charCodeAt(0)) }

export async function decryptChunk(objectKey: Uint8Array, objectId: string, index: number, count: number, ciphertext: Uint8Array) {
  if (!/^[a-f0-9]{32}$/.test(objectId) || count <= 0 || index < 0 || index >= count) throw new Error('Invalid chunk metadata')
  const key = await crypto.subtle.importKey('raw', bytes(objectKey), 'AES-GCM', false, ['decrypt'])
  const id = hex(objectId)
  const aad = concat(encoder.encode('weft.v3.chunk'), id, u64(index), u64(count))
  const nonce = concat(u64(index), new Uint8Array([0, 0, 0, 0]))
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(nonce), additionalData: bytes(aad) }, key, bytes(ciphertext)))
}

export async function decryptSealedArchive(file: Blob, code: string) {
  const archive = await JSZip.loadAsync(await file.arrayBuffer())
  const site = JSON.parse(await archive.file('weft/site.json')!.async('text')) as { pack_id: string; version: number }
  const keys = JSON.parse(await archive.file('weft/sealed/keys.json')!.async('text')) as { entries: Array<{ code_id: string; wrapped: string }> }
  const codeBytes = parseShareCode(code)
  const codeHash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(concat(encoder.encode('weft.v3.code-id'), new Uint8Array([0]), codeBytes))))
  const codeId = [...codeHash.slice(0, 8)].map((value) => value.toString(16).padStart(2, '0')).join('')
  const entry = keys.entries.find((candidate) => candidate.code_id === codeId)
  if (!entry) throw new Error('Invalid or revoked share code')
  const packId = hex(site.pack_id)
  const kek = await hkdf(codeBytes, packId, 'weft.v3.kek', 32)
  const wrapKey = await crypto.subtle.importKey('raw', bytes(kek), 'AES-GCM', false, ['decrypt'])
  const wrapped = base64(entry.wrapped)
  const cek = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(wrapped.slice(0, 12)), additionalData: bytes(concat(encoder.encode('weft.v3.wrap'), packId, u32(site.version))) }, wrapKey, bytes(wrapped.slice(12))))
  const contentKey = await hkdf(cek, new Uint8Array(), 'weft.v3.content', 32)
  const decryptKey = await crypto.subtle.importKey('raw', bytes(contentKey), 'AES-GCM', false, ['decrypt'])
  const encrypted = await archive.file('weft/sealed/content.enc')!.async('uint8array')
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(encrypted.slice(0, 12)), additionalData: bytes(concat(encoder.encode('weft.v3.content'), packId, u32(site.version))) }, decryptKey, bytes(encrypted.slice(12)))
  return new Blob([plaintext], { type: 'application/octet-stream' })
}
