import { useState, type CSSProperties } from 'react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import './folderPocket.css'

export interface FolderPocketProps {
  /** Up to three assets whose covers stick out. */
  ids: readonly string[]
  color?: string
  /** Something is held over the folder: it opens. */
  open?: boolean
  /** Loose things without a folder around them. */
  pile?: boolean
}

/** A folder you can tell by what is in it: the covers of its first things stick out of the pocket. */
export function FolderPocket({ ids, color, open = false, pile = false }: FolderPocketProps) {
  const [failed, setFailed] = useState<readonly string[]>([])
  const covers = ids.filter((id) => !failed.includes(id)).slice(0, 3)
  return (
    <span className="weft-pocket" data-open={open || undefined} data-pile={pile || undefined} aria-hidden="true"
      style={(color ? { '--folder': color } : undefined) as CSSProperties | undefined}>
      {!pile && <i className="weft-pocket-back" />}
      {covers.map((id, i) => (
        <img key={id} data-at={i} src={resolveAssetMediaUrl(id, 'thumb256')} alt="" loading="lazy" draggable={false}
          onError={() => setFailed((gone) => [...gone, id])} />
      ))}
      {pile && covers.length === 0 && <i className="weft-pocket-blank" />}
      {!pile && <i className="weft-pocket-front" />}
    </span>
  )
}
