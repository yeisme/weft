/** Builds what an export holds, in the formats the daemon writes, for the tests of the reader. */
import JSZip from 'jszip'
import { vi } from 'vitest'

export interface ShareFile { id: string; title: string; mime: string; body: string; name?: string; summary?: string; size?: number }

export interface ShareContent {
  title: string
  summary?: string
  markdown: string
  tags?: string[]
  files?: ShareFile[]
  translations?: Array<{ entity_type: 'project' | 'asset'; entity_id?: string; locale: string; title?: string; summary?: string; markdown_doc?: string }>
}

const PACK_ID = 'ab'.repeat(16)
/** Sixteen zero bytes, typed with the letter O. */
export const ACCESS = 'oooo-oooo-0000-0000-0000-0000-00'

const utf8 = (text: string) => new TextEncoder().encode(text)
const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]))
const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')

export async function makePack(content: ShareContent): Promise<Uint8Array> {
  const zip = new JSZip()
  const assets = []
  for (const file of content.files ?? []) {
    const data = utf8(file.body)
    const sha = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer(data))))
    zip.file(`objects/sha256/${sha.slice(0, 2)}/${sha.slice(2, 4)}/${sha}`, data)
    assets.push({
      id: file.id, title: file.title, summary: file.summary, original_name: file.name, blob_sha256: sha,
      blob: { sha256: sha, size: file.size ?? data.length, mime: file.mime },
    })
  }
  zip.file('manifest.json', JSON.stringify({
    schema: 'weft.pack.v2',
    exported_at: '2026-03-05T09:00:00Z',
    projects: [{ title: content.title, summary: content.summary, markdown_doc: content.markdown, tags: content.tags, assets: (content.files ?? []).map((file, position) => ({ asset_id: file.id, position })) }],
    assets,
    translations: content.translations,
  }))
  return zip.generateAsync({ type: 'uint8array' })
}

export const site = (visibility: 'public' | 'sealed') => utf8(JSON.stringify({ schema: 'weft.site.v3', pack_id: PACK_ID, version: 1, visibility }))

/** The two files of a sealed share, locked with `ACCESS`. */
export async function seal(pack: Uint8Array) {
  const packId = new Uint8Array(16).fill(0xab)
  const version = new Uint8Array([0, 0, 0, 1])
  const secret = new Uint8Array(16)
  const derive = async (from: Uint8Array, salt: Uint8Array, info: string) => {
    const key = await crypto.subtle.importKey('raw', buffer(from), 'HKDF', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: buffer(salt), info: buffer(utf8(info)) }, key, 256)
    return crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt'])
  }
  const lock = async (key: CryptoKey, label: string, plain: Uint8Array) => {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buffer(iv), additionalData: buffer(join(utf8(label), packId, version)) }, key, buffer(plain))
    return join(iv, new Uint8Array(locked))
  }
  const contentKey = crypto.getRandomValues(new Uint8Array(32))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer(join(utf8('weft.v3.code-id'), new Uint8Array([0]), secret))))
  const wrapped = btoa(String.fromCharCode(...await lock(await derive(secret, packId, 'weft.v3.kek'), 'weft.v3.wrap', contentKey))).replace(/\+/g, '-').replace(/\//g, '_')
  return {
    keys: utf8(JSON.stringify({ schema: 'weft.keys.v3', pack_id: PACK_ID, version: 1, entries: [{ code_id: hex(digest.slice(0, 8)), wrapped }] })),
    content: await lock(await derive(contentKey, new Uint8Array(), 'weft.v3.content'), 'weft.v3.content', pack),
  }
}

/** Stands in for the folder the page lies in. What is put into `files` later is there at the next request. */
export function serve(files: Record<string, Uint8Array | undefined>) {
  return vi.fn(async (path: string) => {
    const body = files[path.replace(/^\.\//, '')]
    return {
      ok: Boolean(body),
      headers: new Headers(),
      json: async () => JSON.parse(new TextDecoder().decode(body)) as unknown,
      arrayBuffer: async () => buffer(body!),
    }
  })
}
