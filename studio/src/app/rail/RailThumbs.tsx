import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CollectionDTO } from '../../api/types.gen'
import { pictureUrl } from '../../features/vault/media/mediaKind'
import { queryKeys } from '../../state/queryClient'

/** Up to three prints from a folder, fanned out beside its number. */
export function FolderThumbs({ folder }: { folder: CollectionDTO }) {
  const [lost, setLost] = useState<readonly string[]>([])
  const ids = (folder.preview_asset_ids ?? []).filter((id) => !lost.includes(id)).slice(0, 3)
  if (!ids.length) return null
  return (
    <span className="weft-rail-fan" aria-hidden="true">
      {ids.map((id) => <img key={id} src={resolveAssetMediaUrl(id)} alt="" loading="lazy" draggable={false} onError={() => setLost((was) => [...was, id])} />)}
    </span>
  )
}

export const UNSORTED = 'stage:spark -has:folder'

/** The newest things that still lie loose, in one strip. It fades out where the side bar ends. */
export function UnsortedStrip({ onOpen, label }: { onOpen: () => void; label: string }) {
  const params = { q: UNSORTED, limit: 14 }
  const { data } = useQuery({ queryKey: queryKeys.vaultAssets(params), queryFn: ({ signal }) => listAssets(params, signal), staleTime: 20_000 })
  const [lost, setLost] = useState<readonly string[]>([])
  const pictures = (data?.items ?? []).filter((asset) => pictureUrl(asset) && !lost.includes(asset.id)).slice(0, 9)
  if (!pictures.length) return null
  return (
    <button type="button" tabIndex={-1} className="weft-rail-strip" aria-label={label} onClick={onOpen}>
      {pictures.map((asset) => (
        <img key={asset.id} src={pictureUrl(asset)} alt="" loading="lazy" draggable={false} onError={() => setLost((was) => [...was, asset.id])}
          style={{ aspectRatio: Math.min(1.7, Math.max(0.72, (asset.blob?.width || 4) / (asset.blob?.height || 3))) }} />
      ))}
    </button>
  )
}
