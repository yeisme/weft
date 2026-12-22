import {
  ArrowRightCircle,
  ExternalLink,
  Eye,
  FolderMinus,
  LayoutDashboard,
  Radar,
  Star,
  StarOff,
  Trash2,
} from 'lucide-react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import type { TranslatorFn } from '../../i18n'
import type { M13SpatialCopyKey } from '../../i18n/m13SpatialCopy'
import { getNextAssetStage } from './AssetCardHoverBar'

export interface AssetContextActions {
  asset: AssetDTO
  readOnly: boolean
  t: TranslatorFn
  st: (key: M13SpatialCopyKey, params?: Record<string, string | number>) => string
  onPreview: (asset: AssetDTO) => void
  onOpenExternal: (url: string) => void
  onToggleStar: (asset: AssetDTO) => void
  onSetStage: (asset: AssetDTO, stage: AssetStage) => void
  onAddToCanvas: (asset: AssetDTO) => void
  onStartResearchWatch: (asset: AssetDTO) => void
  onRemoveFromFolder?: (asset: AssetDTO) => void
  onDelete: (asset: AssetDTO) => void
}

export function buildAssetContextMenuItems({
  asset,
  readOnly,
  t,
  st,
  onPreview,
  onOpenExternal,
  onToggleStar,
  onSetStage,
  onAddToCanvas,
  onStartResearchWatch,
  onRemoveFromFolder,
  onDelete,
}: AssetContextActions): ContextMenuItem[] {
  const nextStage = getNextAssetStage(asset.stage)
  const starred = asset.rating >= 5
  const items: ContextMenuItem[] = [
    {
      id: 'preview',
      label: st('ctx.previewDetails'),
      icon: <Eye className="h-3.5 w-3.5" />,
      shortcut: 'Space',
      onSelect: () => onPreview(asset),
    },
  ]

  if (asset.source_url) {
    items.push({
      id: 'open-url',
      label: st('ctx.openExternal'),
      icon: <ExternalLink className="h-3.5 w-3.5" />,
      onSelect: () => onOpenExternal(asset.source_url!),
    })
  }

  if (!readOnly) {
    items.push({ id: 'div-1', divider: true })
    items.push({
      id: 'toggle-star',
      label: starred ? st('ctx.unstar') : st('ctx.star'),
      icon: starred ? <StarOff className="h-3.5 w-3.5" /> : <Star className="h-3.5 w-3.5" />,
      shortcut: starred ? '0' : '5',
      onSelect: () => onToggleStar(asset),
    })

    if (nextStage) {
      items.push({
        id: 'advance-stage',
        label: st('ctx.advanceStage', { stage: t(`stage.${nextStage}` as const) }),
        icon: <ArrowRightCircle className="h-3.5 w-3.5" />,
        onSelect: () => onSetStage(asset, nextStage),
      })
    } else if (asset.stage !== 'curated') {
      items.push({
        id: 'stage-curated',
        label: st('ctx.stageCurated'),
        icon: <ArrowRightCircle className="h-3.5 w-3.5" />,
        onSelect: () => onSetStage(asset, 'curated'),
      })
    }

    items.push({ id: 'div-2', divider: true })
    items.push({
      id: 'add-to-canvas',
      label: st('ctx.addToCanvas'),
      icon: <LayoutDashboard className="h-3.5 w-3.5" />,
      onSelect: () => onAddToCanvas(asset),
    })
    items.push({
      id: 'start-watch',
      label: st('ctx.startWatch'),
      icon: <Radar className="h-3.5 w-3.5" />,
      onSelect: () => onStartResearchWatch(asset),
    })
    if (onRemoveFromFolder) {
      items.push({
        id: 'remove-from-folder',
        label: t('folder.removeAsset'),
        icon: <FolderMinus className="h-3.5 w-3.5" />,
        onSelect: () => onRemoveFromFolder(asset),
      })
    }
    items.push({ id: 'div-3', divider: true })
    items.push({
      id: 'delete-asset',
      label: st('ctx.deleteAsset'),
      icon: <Trash2 className="h-3.5 w-3.5" />,
      danger: true,
      onSelect: () => onDelete(asset),
    })
  }

  return items
}
