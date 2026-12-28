import { useState } from 'react'
import { Pin } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { findPaperSwatch } from '../../design/swatches'

/** The sign of a tag, in the colour somebody gave it. One that is not of the twelve may be as dark as the page, so it takes some of the ink. */
export function TagSign({ color }: { color?: string }) {
  const seen = color && !findPaperSwatch(color) ? `color-mix(in oklab, ${color} 62%, var(--ink))` : color
  return <i className="weft-tag-sign" aria-hidden="true" style={seen ? { color: seen } : undefined}>#</i>
}

/** Its sign and its word, with a pin when it is kept on top. */
export function TagName({ tag }: { tag: TagWithPreviewDTO }) {
  return <><TagSign color={tag.color} />{tag.key}{tag.pinned && <Pin className="weft-tag-pin" size={12} strokeWidth={2} aria-hidden="true" />}</>
}

/** What has the tag: its pictures side by side, or the names of the things when none of them can be shown. */
export function TagFace({ tag }: { tag: TagWithPreviewDTO }) {
  const [lost, setLost] = useState<readonly string[]>([])
  const things = (tag.preview_assets ?? []).slice(0, 4)
  const pictures = things.filter((asset) => asset.thumb_url && !lost.includes(asset.id))
  if (!pictures.length) {
    return (
      <div className="weft-plate-face weft-tag-names" data-testid={`tag-names-${tag.key}`}>
        {things.map((asset) => <span key={asset.id}>{asset.title || asset.id}</span>)}
      </div>
    )
  }
  return (
    <div className="weft-plate-face" data-count={pictures.length} data-testid={`tag-collage-${tag.key}`}>
      {pictures.map((asset, i) => {
        const large = pictures.length < 3 || (pictures.length === 3 && i === 0)
        return <img key={asset.id} src={large ? resolveAssetMediaUrl(asset.id, 'preview1024') : asset.thumb_url} alt="" loading="lazy" draggable={false} onError={() => setLost((was) => [...was, asset.id])} />
      })}
    </div>
  )
}
