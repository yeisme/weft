import JSZip from 'jszip'
import { getSessionToken } from '../../api/client'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import type { AttachedEntity } from '../ai/agentEntities'

export function buildSelectedAgentEntities(assets: readonly AssetDTO[]): AttachedEntity[] {
  return assets.map((a) => ({
    kind: 'asset',
    id: a.id,
    title: a.title || a.id,
    thumbUrl:
      a.thumb_url ||
      (a.blob?.media_kind === 'image' || a.blob?.media_kind === 'video'
        ? resolveAssetMediaUrl(a.id, 'thumb256')
        : undefined),
    mediaKind: a.blob?.media_kind,
    sourceType: a.source_type,
  }))
}

export interface PackProgress {
  done: number
  total: number
  /** Normalized 0..1 progress across asset fetches and ZIP compression. */
  ratio: number
  currentTitle?: string
}

export interface PackSelectedResult {
  blob: Blob
  filename: string
  bundledCount: number
  failedCount: number
  totalCount: number
}

export interface PackSelectedOptions {
  note?: string
  signal?: AbortSignal
  onProgress?: (progress: PackProgress) => void
  fetcher?: typeof fetch
}

function safeFileBase(raw: string): string {
  return (
    raw
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-_.]+|[-_.]+$/g, '')
      .slice(0, 48) || 'asset'
  )
}

function extFromMime(mime?: string): string {
  if (!mime) return 'bin'
  const sub = mime.split('/')[1]?.split(';')[0]?.trim().toLowerCase()
  if (!sub) return 'bin'
  if (sub === 'jpeg') return 'jpg'
  if (sub === 'svg+xml') return 'svg'
  if (sub === 'markdown') return 'md'
  if (sub === 'plain') return 'txt'
  if (sub === 'x-wav') return 'wav'
  if (sub === 'mpeg') return 'mp3'
  return sub.replace(/[^a-z0-9]/g, '') || 'bin'
}

/**
 * Bundles selected vault assets plus a structured `manifest.json` and readable `index.md`
 * client-side using JSZip, reporting smooth 0..1 progress suitable for a radial ring.
 */
export async function packSelectedAssets(
  assets: readonly AssetDTO[],
  options?: PackSelectedOptions,
): Promise<PackSelectedResult> {
  const zip = new JSZip()
  const filesFolder = zip.folder('assets')
  const usedNames = new Set<string>()
  const fetcher = options?.fetcher ?? fetch
  const total = assets.length
  const exportedAt = new Date().toISOString()

  const manifestItems: Record<string, unknown>[] = []
  const mdLines: string[] = [
    '# Weft Selection Pack',
    '',
    ...(options?.note ? [`> ${options.note}`, ''] : []),
    `Exported: ${exportedAt} (${total} items)`,
    '',
  ]

  let bundledCount = 0

  for (let i = 0; i < total; i += 1) {
    if (options?.signal?.aborted) {
      throw new DOMException('Pack aborted', 'AbortError')
    }

    const asset = assets[i]
    const tags = (asset.tags ?? []).map(formatTagLabel)
    const ext = extFromMime(asset.blob?.mime)
    const base = `${safeFileBase(asset.title || asset.id)}-${asset.id.slice(-6)}`
    let filename = `${base}.${ext}`
    let suffix = 2
    while (usedNames.has(filename)) {
      filename = `${base}-${suffix}.${ext}`
      suffix += 1
    }
    usedNames.add(filename)

    let status: 'bundled' | 'metadata_only' = 'metadata_only'
    try {
      const url = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
      const headers = new Headers()
      const token = getSessionToken()
      if (token) headers.set('X-Weft-Token', token)
      const res = await fetcher(url, {
        signal: options?.signal,
        credentials: 'same-origin',
        headers,
      })
      if (res.ok && filesFolder) {
        const buf = await res.arrayBuffer()
        filesFolder.file(filename, buf)
        bundledCount += 1
        status = 'bundled'
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err
      // Preserve metadata in manifest.json even if a binary stream is temporarily unreachable.
    }

    manifestItems.push({
      id: asset.id,
      title: asset.title,
      stage: asset.stage,
      rating: asset.rating,
      tags,
      mime: asset.blob?.mime,
      size: asset.blob?.size,
      sha256: asset.blob_sha256,
      source_url: asset.source_url,
      created_at: asset.created_at,
      zip_path: status === 'bundled' ? `assets/${filename}` : null,
      status,
    })

    mdLines.push(
      `## ${i + 1}. ${asset.title || asset.id}`,
      `- **ID**: \`${asset.id}\` | **Stage**: ${asset.stage} | **Rating**: ${asset.rating}/5`,
      ...(tags.length > 0 ? [`- **Tags**: ${tags.map((tg) => `#${tg}`).join(' ')}`] : []),
      ...(asset.note ? ['', asset.note] : []),
      '',
    )

    const fetchRatio = total > 0 ? ((i + 1) / total) * 0.85 : 0.85
    options?.onProgress?.({
      done: i + 1,
      total,
      ratio: fetchRatio,
      currentTitle: asset.title || asset.id,
    })
  }

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        version: 1,
        exported_at: exportedAt,
        note: options?.note ?? '',
        count: total,
        bundled_count: bundledCount,
        items: manifestItems,
      },
      null,
      2,
    ),
  )
  zip.file('index.md', mdLines.join('\n'))

  const blob = await zip.generateAsync({ type: 'blob' }, (meta) => {
    const ratio = Math.min(1, 0.85 + (meta.percent / 100) * 0.15)
    options?.onProgress?.({ done: total, total, ratio })
  })

  options?.onProgress?.({ done: total, total, ratio: 1 })

  const stamp = exportedAt.slice(0, 10).replace(/-/g, '')
  return {
    blob,
    filename: `weft-pack-${stamp}-${total}items.zip`,
    bundledCount,
    failedCount: Math.max(0, total - bundledCount),
    totalCount: total,
  }
}

export function triggerZipDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
