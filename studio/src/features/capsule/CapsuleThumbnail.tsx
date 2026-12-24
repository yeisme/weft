import { useState } from 'react'
import { Code2, FileText, Film, Image as ImageIcon, Music } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { pictureUrl } from '../vault/media/mediaKind'

const marks = { image: ImageIcon, video: Film, document: FileText, interactive: Code2, audio: Music }

/** Only use the local media routes. */
export function CapsuleThumbnail({ asset, hostKind, showName = false }: {
  asset: AssetDTO
  hostKind: 'browser' | 'mygo'
  showName?: boolean
}) {
  const [failed, setFailed] = useState('')
  if (asset.sensitivity === 'restricted') return null
  const kind = asset.blob?.media_kind
  const src = resolveAssetMediaUrl(asset.id, 'thumb256', hostKind)
  const label = asset.title || asset.id
  if (failed === src || (kind && !pictureUrl(asset))) {
    const Mark = marks[kind ?? 'document'] ?? FileText
    return (
      <span className="at-well flex h-full w-full flex-col items-center justify-center gap-1 text-[var(--ink-2)]">
        <Mark size={showName ? 20 : 15} aria-hidden />
        {showName && <span className="line-clamp-2 px-1 text-center text-[10px]">{label}</span>}
      </span>
    )
  }
  return <img src={src} alt={label} loading={showName ? 'lazy' : 'eager'} onError={() => setFailed(src)} className="h-full w-full object-cover" />
}
