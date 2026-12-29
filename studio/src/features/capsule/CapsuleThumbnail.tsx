import { useState } from 'react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { KindMark } from '../vault/objects/KindMark'
import { pictureUrl } from '../vault/media/mediaKind'
import { nameOf, useCapsuleWords } from './capsuleWords'

/** Only use the local media routes. */
export function CapsuleThumbnail({ asset, hostKind, showName = false }: {
  asset: AssetDTO
  hostKind: 'browser' | 'mygo'
  /** A tile has room for the name of what has no picture. */
  showName?: boolean
}) {
  const words = useCapsuleWords()
  const [failed, setFailed] = useState('')
  if (asset.sensitivity === 'restricted') return null
  const kind = asset.blob?.media_kind
  const src = resolveAssetMediaUrl(asset.id, 'thumb256', hostKind)
  const label = nameOf(asset, words)
  if (failed === src || (kind && !pictureUrl(asset))) {
    return (
      <span className="weft-capsule-sign">
        <KindMark asset={asset} size={showName ? 20 : 16} />
        {showName && <span>{label}</span>}
      </span>
    )
  }
  return <img src={src} alt={label} loading={showName ? 'lazy' : 'eager'} onError={() => setFailed(src)} />
}
