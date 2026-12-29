import JSZip from 'jszip'
import { MAX_SHARE_CONTENT_BYTES } from './resources'

/** What the browser is asked to hold at once. Larger files are named, not opened. */
export const MAX_BROWSER_OBJECT_BYTES = 256 * 1024 * 1024
/** A film up to this size is opened with the page, so that it shows its first picture. */
export const MAX_OPENED_FILM_BYTES = 32 * 1024 * 1024

interface BlobMeta { size?: number; mime?: string; media_kind?: string }

interface Manifest {
  exported_at?: string
  projects?: Array<{ title?: string; summary?: string; markdown_doc?: string; tags?: string[]; cover_asset_id?: string; assets?: Array<{ asset_id: string; position?: number }> }>
  assets?: Array<{ id: string; title?: string; summary?: string; original_name?: string; blob_sha256?: string; blob?: BlobMeta }>
  blobs?: Array<BlobMeta & { sha256: string }>
  translations?: Array<{ entity_type?: string; entity_id?: string; locale?: string; title?: string; summary?: string; markdown_doc?: string }>
}

export type AssetKind = 'image' | 'audio' | 'video' | 'file'

export interface PackAsset {
  id: string
  title: string
  summary: string
  /** What the file is called when it is saved. */
  file: string
  kind: AssetKind
  mime: string
  size: number
  /** A picture, a sound or a small film is there at once; a larger film or another file when it is asked for. */
  url: string
  /** `null` when it is too large for a browser to hold. */
  open: () => Promise<Blob | null>
}

export interface PackText { title: string; summary: string; markdown: string }

export interface PackTranslation extends Partial<PackText> {
  locale: string
  /** What the files are called in this language. */
  assets: Record<string, { title?: string; summary?: string }>
}

export interface PackView {
  original: PackText
  translations: PackTranslation[]
  tags: string[]
  coverId: string
  sharedAt: string
  assets: PackAsset[]
  release: () => void
}

/** Why a share cannot be read, in a form the page can say in the reader's words. */
export class ShareError extends Error {
  constructor(readonly reason: 'broken' | 'too-large') {
    super(reason === 'too-large' ? 'Share content is too large' : 'Share content is broken')
  }
}

const kindOf = (mime: string): AssetKind => (mime.startsWith('image/') ? 'image' : mime.startsWith('audio/') ? 'audio' : mime.startsWith('video/') ? 'video' : 'file')

const ENDINGS: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'video/webm': 'webm',
  'application/pdf': 'pdf', 'text/markdown': 'md', 'text/plain': 'txt', 'text/html': 'html', 'application/json': 'json',
}

/** A saved file keeps its ending, so that it opens with a double click. */
const fileName = (name: string, mime: string) => (/\.[a-z0-9]{1,6}$/i.test(name) || !ENDINGS[mime] ? name : `${name}.${ENDINGS[mime]}`)

/** A translation of the text of the document, or of the names of its files, by language. */
function readTranslations(manifest: Manifest): PackTranslation[] {
  const byLocale = new Map<string, PackTranslation>()
  for (const tr of manifest.translations ?? []) {
    const locale = tr.locale?.trim()
    if (!locale) continue
    const held = byLocale.get(locale) ?? { locale, assets: {} }
    if (tr.entity_type === 'project') Object.assign(held, { title: tr.title?.trim(), summary: tr.summary?.trim(), markdown: tr.markdown_doc?.trim() })
    else if (tr.entity_type === 'asset' && tr.entity_id) held.assets[tr.entity_id] = { title: tr.title?.trim(), summary: tr.summary?.trim() }
    byLocale.set(locale, held)
  }
  return [...byLocale.values()]
}

/** Opens the pack of a share: the document, its translations, and the files that came with it. */
export async function readPack(blob: Blob): Promise<PackView> {
  if (blob.size > MAX_SHARE_CONTENT_BYTES) throw new ShareError('too-large')
  let manifest: Manifest
  let archive: JSZip
  try {
    archive = await JSZip.loadAsync(await blob.arrayBuffer())
    const entry = archive.file('manifest.json')
    if (!entry) throw new ShareError('broken')
    manifest = JSON.parse(await entry.async('text')) as Manifest
  } catch {
    throw new ShareError('broken')
  }

  const project = manifest.projects?.[0]
  const blobs = new Map((manifest.blobs ?? []).map((item) => [item.sha256, item]))
  const position = new Map((project?.assets ?? []).map((item, index) => [item.asset_id, item.position ?? index]))
  const listed = [...(manifest.assets ?? [])].sort((a, b) => (position.get(a.id) ?? 1e9) - (position.get(b.id) ?? 1e9))
  const urls: string[] = []
  const assets: PackAsset[] = []
  let held = 0

  for (const asset of listed) {
    const sha = asset.blob_sha256
    if (!sha || !/^[a-f0-9]{64}$/.test(sha)) continue
    const object = archive.file(`objects/sha256/${sha.slice(0, 2)}/${sha.slice(2, 4)}/${sha}`)
    if (!object) continue
    const meta = asset.blob ?? blobs.get(sha)
    const mime = meta?.mime || 'application/octet-stream'
    const size = meta?.size ?? blobs.get(sha)?.size ?? 0
    const kind = kindOf(mime)
    const open = async () => {
      if (size > MAX_BROWSER_OBJECT_BYTES) return null
      const bytes = await object.async('uint8array')
      return bytes.byteLength > MAX_BROWSER_OBJECT_BYTES ? null : new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime })
    }
    let url = ''
    const atOnce = kind === 'image' || kind === 'audio' || (kind === 'video' && size <= MAX_OPENED_FILM_BYTES)
    if (atOnce && held + size <= MAX_BROWSER_OBJECT_BYTES) {
      const data = await open()
      if (data && held + data.size <= MAX_BROWSER_OBJECT_BYTES) {
        held += data.size
        url = URL.createObjectURL(data)
        urls.push(url)
      }
    }
    const title = asset.title?.trim() || asset.original_name?.trim() || sha.slice(0, 8)
    assets.push({ id: asset.id, title, summary: asset.summary?.trim() ?? '', file: fileName(asset.original_name?.trim() || title, mime), kind, mime, size, url, open })
  }

  return {
    original: { title: project?.title?.trim() ?? '', summary: project?.summary?.trim() ?? '', markdown: project?.markdown_doc ?? '' },
    translations: readTranslations(manifest),
    tags: project?.tags ?? [],
    coverId: project?.cover_asset_id ?? '',
    sharedAt: manifest.exported_at ?? '',
    assets,
    release: () => urls.forEach((url) => URL.revokeObjectURL(url)),
  }
}

/** Hands a file to the browser to save. */
export function saveFile(name: string, data: Blob) {
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
