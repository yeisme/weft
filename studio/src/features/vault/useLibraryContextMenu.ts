import { useMemo } from 'react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { buildAssetContextMenuItems } from './assetContextItems'

interface UseLibraryContextMenuOptions {
  asset: AssetDTO | undefined
  readOnly: boolean
  onPreview: (asset: AssetDTO) => void
  onOpenExternal: (url: string) => void
  onToggleStar: (asset: AssetDTO) => void
  onSetStage: (asset: AssetDTO, nextStage: AssetStage) => void
  onAddToCanvas: (asset: AssetDTO) => void
  onStartResearchWatch: (asset: AssetDTO) => void
  onRemoveFromFolder?: (asset: AssetDTO) => void
  onDelete: (asset: AssetDTO) => void
}

/** Right-click menu items for a library tile, memoized on the target asset and handlers. */
export function useLibraryContextMenu({
  asset,
  readOnly,
  onPreview,
  onOpenExternal,
  onToggleStar,
  onSetStage,
  onAddToCanvas,
  onStartResearchWatch,
  onRemoveFromFolder,
  onDelete,
}: UseLibraryContextMenuOptions) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()

  return useMemo(() => {
    if (!asset) return []
    return buildAssetContextMenuItems({
      asset,
      readOnly,
      t,
      st,
      onPreview,
      onOpenExternal: (url) => onOpenExternal(url),
      onToggleStar,
      onSetStage,
      onAddToCanvas,
      onStartResearchWatch,
      onRemoveFromFolder,
      onDelete,
    })
  }, [asset, onDelete, onAddToCanvas, onOpenExternal, onPreview, onRemoveFromFolder, onSetStage, onStartResearchWatch, onToggleStar, readOnly, st, t])
}

