import { useState } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { pictureUrl } from '../vault/media/mediaKind'
import { KindMark } from '../vault/objects/KindMark'

/** A thing as a small picture, or its sign where it has none. The name beside it says what it is. */
export function CompareFace({ asset, large = false }: { asset: AssetDTO; large?: boolean }) {
  const [lost, setLost] = useState('')
  const url = pictureUrl(asset, large ? 'preview1024' : 'thumb256')
  // Only pictures the vault itself serves.
  const picture = url && url !== lost && /^\/(api|media)\//.test(url) ? url : ''
  return (
    <span className="weft-compare-face" data-large={large || undefined} aria-hidden="true">
      {picture ? <img src={picture} alt="" loading="lazy" draggable={false} onError={() => setLost(picture)} /> : <KindMark asset={asset} size={large ? 26 : 18} />}
    </span>
  )
}
