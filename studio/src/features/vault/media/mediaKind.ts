import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import { formats } from '../../../formats/registry'
import type { AssetDTO, MediaKind } from '../../../api/types.gen'

export const UNIVERSAL_MEDIA_ACCEPT = ''

export function inferMediaKindFromMime(mime?: string, explicitKind?: string): MediaKind {
  if (
    explicitKind === 'image' ||
    explicitKind === 'video' ||
    explicitKind === 'audio' ||
    explicitKind === 'document' ||
    explicitKind === 'interactive'
  ) {
    return explicitKind
  }
  const m = (mime ?? '').toLowerCase()
  if (m === 'text/html') return 'interactive'
  if (m.startsWith('video/')) return 'video'
  if (m.startsWith('audio/')) return 'audio'
  if (
    m === 'application/pdf' ||
    m === 'text/markdown' ||
    m === 'text/plain' ||
    m === 'application/json' ||
    m === 'application/lottie+json'
  ) {
    return 'document'
  }
  return 'image'
}

export function resolveAssetMediaKind(asset: Pick<AssetDTO, 'blob'>): MediaKind {
  return inferMediaKindFromMime(asset.blob?.mime, asset.blob?.media_kind)
}

export function pictureUrl(asset: AssetDTO | undefined, size: 'thumb256' | 'preview1024' = 'thumb256') {
  if (!asset?.blob) return undefined
  const { format, preview } = asset.blob
  const kind = resolveAssetMediaKind(asset)
  if (preview !== 'ready') {
    if (!format) {
      if (kind !== 'image' && kind !== 'video') return undefined
    } else if (kind === 'image' && formats[format]?.browser === 'yes') {
      return asset.display_url || asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
    } else return undefined
  }
  return (size === 'thumb256' ? asset.thumb_url : asset.preview_url) || resolveAssetMediaUrl(asset.id, size)
}

/** How a cover fills a small frame. A page is cut at its foot, never in the middle, where it may be empty. */
export function coverCrop(asset: Pick<AssetDTO, 'blob'>): string {
  return resolveAssetMediaKind(asset) === 'document' ? 'object-cover object-top' : 'object-cover'
}

// The registry also marks containers with extractable text, such as Word and EPUB.
export function isTextFormat(id?: string) {
  const f = formats[id ?? '']
  return f?.text && f.browser === 'yes' && id !== 'pdf'
}

export function needsFileStage(asset: AssetDTO, failed = false) {
  const id = asset.blob?.format
  if (!id) return false
  const kind = resolveAssetMediaKind(asset)
  if (kind === 'document') return id !== 'pdf' && !isTextFormat(id)
  if (kind === 'interactive') return false
  return failed || !asset.display_url || (kind === 'video' && formats[id]?.browser === 'no')
}

/** The addresses that come with an asset say whether it lies in the trash. */
export function inTrash(asset: Pick<AssetDTO, 'content_url'>): boolean {
  return Boolean(asset.content_url?.includes('trashed=1'))
}

/** What lies in the trash is only handed out to somebody who asks for it there. */
export function trashed(url: string, asset: Pick<AssetDTO, 'content_url'>): string {
  return inTrash(asset) && !url.includes('trashed=1') ? `${url}${url.includes('?') ? '&' : '?'}trashed=1` : url
}

export function documentUrl(asset: AssetDTO) {
  const b = asset.blob
  if (b?.has_text && b.size < 2 * 1024 ** 2 && isTextFormat(b.format) && resolveAssetMediaKind(asset) === 'document') {
    return trashed(resolveAssetMediaUrl(asset.id, 'text'), asset)
  }
  return asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
}

export function needsFileCard(asset: AssetDTO) {
  const b = asset.blob
  if (!b?.format) return false
  const kind = resolveAssetMediaKind(asset)
  if (kind === 'image') return b.preview !== 'pending' && !pictureUrl(asset)
  if (kind === 'video') return formats[b.format]?.browser === 'no'
  return kind === 'document' && !isTextFormat(b.format) && (b.preview === 'ready' || !b.has_text)
}

export function isSandboxedHtmlOrSvg(mime?: string, mediaKind?: string): boolean {
  const m = (mime ?? '').toLowerCase()
  return m === 'text/html' || m === 'image/svg+xml' || mediaKind === 'interactive'
}

/** Returns true when the asset is an SVG vector image (`image/svg+xml` or `.svg` filename). */
export function isSvgAsset(asset: Pick<AssetDTO, 'blob' | 'title'>): boolean {
  const mime = (asset.blob?.mime ?? '').toLowerCase()
  if (asset.blob?.format) return asset.blob.format === 'svg'
  if (mime === 'image/svg+xml') return true
  return (asset.title ?? '').trim().toLowerCase().endsWith('.svg')
}

/** Detects SMIL or CSS keyframe animation primitives in SVG markup. */
export function isAnimatedSvgMarkup(markup: string): boolean {
  if (!markup) return false
  return /<animate(?:Transform|Motion)?\b|<set\b|@keyframes\b/i.test(markup)
}

/** Detects whether an SVG asset explicitly requires opaque sandboxed script execution. */
export function isScriptedSvgAsset(asset: Pick<AssetDTO, 'excerpt' | 'tags'>): boolean {
  if (asset.excerpt && /<script\b/i.test(asset.excerpt)) return true
  return (asset.tags ?? []).some((tag) => {
    const val = tag.value.toLowerCase()
    return val === 'interactive-svg' || val === 'scripted-svg'
  })
}

/** Validates the canonical Bodymovin / Lottie JSON signature (`v`, `fr`, `ip`, `op`, `layers`). */
export function isLottieAnimationData(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const obj = value as Record<string, unknown>
  return (
    typeof obj.v === 'string' &&
    typeof obj.fr === 'number' &&
    Number.isFinite(obj.fr) &&
    obj.fr > 0 &&
    typeof obj.ip === 'number' &&
    Number.isFinite(obj.ip) &&
    typeof obj.op === 'number' &&
    Number.isFinite(obj.op) &&
    obj.op >= obj.ip &&
    Array.isArray(obj.layers)
  )
}

/**
 * Detects Lottie JSON assets from MIME/extension + excerpt JSON signature (`v`, `fr`, `ip`, `op`, `layers`)
 * or explicit `lottie` tag/extension without fetching the full blob upfront.
 */
export function isLottieJsonAsset(
  asset: Pick<AssetDTO, 'blob' | 'title' | 'excerpt' | 'tags'>,
): boolean {
  const mime = (asset.blob?.mime ?? '').toLowerCase()
  const title = (asset.title ?? '').trim().toLowerCase()
  if (mime === 'application/lottie+json') return true
  const isJsonLike = mime === 'application/json' || title.endsWith('.json')
  if (!isJsonLike) return false

  if (title.endsWith('.lottie.json')) return true
  if ((asset.tags ?? []).some((tag) => tag.value.toLowerCase() === 'lottie')) return true

  const excerpt = (asset.excerpt ?? '').trim()
  if (!excerpt) return false
  if (excerpt.startsWith('{')) {
    try {
      if (isLottieAnimationData(JSON.parse(excerpt))) return true
    } catch {
      // Truncated excerpts can still expose top-level Bodymovin header keys.
    }
    return (
      /"v"\s*:\s*"/.test(excerpt) &&
      /"fr"\s*:\s*\d/.test(excerpt) &&
      /"ip"\s*:\s*\d/.test(excerpt) &&
      /"op"\s*:\s*\d/.test(excerpt) &&
      /"layers"\s*:\s*\[/.test(excerpt)
    )
  }
  return false
}

export function formatDurationMs(ms?: number): string {
  if (!ms || ms <= 0) return '—'
  const totalSec = Math.max(0, Math.round(ms / 1000))
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  return `${min}:${sec.toString().padStart(2, '0')}`
}

export function formatTimeSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const s = Math.round(sec)
  const min = Math.floor(s / 60)
  const rem = s % 60
  return `${min}:${rem.toString().padStart(2, '0')}`
}

export function clipboardFiles(data: DataTransfer | null | undefined): File[] {
  if (data?.files?.length) return Array.from(data.files)
  return Array.from(data?.items ?? []).flatMap(item => {
    const file = item.kind === 'file' ? item.getAsFile() : null
    return file ? [file] : []
  })
}
