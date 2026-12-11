import JSZip from 'jszip'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'

export interface BatchExportResult {
  blob: Blob
  filename: string
  exportedFiles: number
}

function safeFileBase(raw: string): string {
  return (
    raw
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '-')
      .slice(0, 48) || 'asset'
  )
}

function extFromMime(mime?: string): string {
  if (!mime) return 'bin'
  const sub = mime.split('/')[1]?.split(';')[0]?.trim()
  if (!sub) return 'bin'
  if (sub === 'jpeg') return 'jpg'
  if (sub === 'svg+xml') return 'svg'
  if (sub === 'markdown') return 'md'
  if (sub === 'plain') return 'txt'
  return sub
}

export async function buildVaultExportZip(
  assets: readonly AssetDTO[],
  options?: {
    note?: string
    onProgress?: (done: number, total: number) => void
  },
): Promise<BatchExportResult> {
  const zip = new JSZip()
  const filesFolder = zip.folder('assets')
  const manifestItems: Record<string, unknown>[] = []
  const mdLines: string[] = [
    '# Weft Vault Export',
    '',
    options?.note ? `> ${options.note}` : '',
    '',
    `Exported: ${new Date().toISOString()} (${assets.length} items)`,
    '',
  ]

  let exportedFiles = 0
  const total = assets.length

  for (let i = 0; i < assets.length; i += 1) {
    const asset = assets[i]
    const tags = (asset.tags ?? []).map(formatTagLabel)
    const ext = extFromMime(asset.blob?.mime)
    const filename = `${safeFileBase(asset.title || asset.id)}-${asset.id.slice(-6)}.${ext}`

    manifestItems.push({
      id: asset.id,
      title: asset.title,
      stage: asset.stage,
      rating: asset.rating,
      tags,
      mime: asset.blob?.mime,
      size: asset.blob?.size,
      sha256: asset.blob_sha256,
      created_at: asset.created_at,
      zip_path: `assets/${filename}`,
    })

    mdLines.push(
      `## ${i + 1}. ${asset.title || asset.id}`,
      `- **ID**: \`${asset.id}\` | **Stage**: ${asset.stage} | **Rating**: ${asset.rating}/5`,
      tags.length > 0 ? `- **Tags**: ${tags.map((t) => `#${t}`).join(' ')}` : '',
      asset.note ? `\n${asset.note}\n` : '',
      '',
    )

    try {
      const url = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
      const res = await fetch(url)
      if (res.ok && filesFolder) {
        const buf = await res.arrayBuffer()
        filesFolder.file(filename, buf)
        exportedFiles += 1
      }
    } catch {
      // Fallback gracefully: manifest.json + index.md still preserve full metadata.
    }

    options?.onProgress?.(i + 1, total)
  }

  zip.file('manifest.json', JSON.stringify({ exported_at: new Date().toISOString(), items: manifestItems }, null, 2))
  zip.file('index.md', mdLines.filter((line) => line !== undefined).join('\n'))

  const blob = await zip.generateAsync({ type: 'blob' })
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  return {
    blob,
    filename: `weft-vault-export-${stamp}.zip`,
    exportedFiles,
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
