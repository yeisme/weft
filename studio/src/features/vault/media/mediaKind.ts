import type { AssetDTO, MediaKind } from '../../../api/types.gen'

export const UNIVERSAL_MEDIA_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'application/pdf',
  'text/markdown',
  'text/plain',
  'application/json',
  'text/html',
  '.md',
  '.json',
  '.html',
  '.htm',
  '.svg',
  '.pdf',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.ogg',
].join(',')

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
    m === 'application/json'
  ) {
    return 'document'
  }
  return 'image'
}

export function resolveAssetMediaKind(asset: Pick<AssetDTO, 'blob'>): MediaKind {
  return inferMediaKindFromMime(asset.blob?.mime, asset.blob?.media_kind)
}

export function isSandboxedHtmlOrSvg(mime?: string, mediaKind?: string): boolean {
  const m = (mime ?? '').toLowerCase()
  return m === 'text/html' || m === 'image/svg+xml' || mediaKind === 'interactive'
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
