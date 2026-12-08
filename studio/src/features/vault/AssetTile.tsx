import type { MouseEvent as ReactMouseEvent } from 'react'
import { Check } from 'lucide-react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import type { TileDensity } from '../../state/libraryZoom'
import type { CardScale } from '../../state/ui'
import { AssetCardHoverBar } from './AssetCardHoverBar'
import { AssetCardPreview } from './AssetCardPreview'
import { resolveAssetMediaKind } from './media/mediaKind'

export interface AssetTileProps {
  asset: AssetDTO
  active: boolean
  checked: boolean
  anyChecked: boolean
  readOnly?: boolean
  cardScale?: CardScale
  density?: TileDensity
  height?: number
  onSelect: () => void
  onOpen: () => void
  onToggleCheck: (e: ReactMouseEvent) => void
  onQuickRate?: (asset: AssetDTO, rating: number) => void
  onAdvanceStage?: (asset: AssetDTO, nextStage: AssetStage) => void
  onContextMenu?: (e: ReactMouseEvent, asset: AssetDTO) => void
}

export function AssetTile({
  asset,
  active,
  checked,
  anyChecked,
  readOnly = false,
  cardScale = 'md',
  density,
  height,
  onSelect,
  onOpen,
  onToggleCheck,
  onQuickRate,
  onAdvanceStage,
  onContextMenu,
}: AssetTileProps) {
  const { lct } = useLibraryCraftT()
  const kind = resolveAssetMediaKind(asset)
  const isVisualTile = kind === 'image' || kind === 'video'
  const isCompact = density === 'compact'

  const ringClass = active
    ? 'ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-canvas)]'
    : checked
      ? 'ring-2 ring-[var(--ink)]'
      : ''

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-weft-asset-id', asset.id)
        e.dataTransfer.setData('text/plain', `weft://asset/${asset.id}`)
        e.dataTransfer.effectAllowed = 'copyLink'
      }}
      onContextMenu={(e) => onContextMenu?.(e, asset)}
      data-asset-tile="true"
      data-testid={`asset-tile-${asset.id}`}
      data-density={density ?? 'standard'}
      data-selected={active ? 'true' : undefined}
      style={height ? { height } : undefined}
      className={`weft-card-interactive group relative flex w-full flex-col overflow-hidden bg-[var(--bg-surface)] text-left ${
        isCompact ? 'rounded-[10px]' : 'rounded-[14px]'
      } ${ringClass}`}
    >
      {/* Multi-select checkbox */}
      <button
        type="button"
        aria-label={lct('library.selectAssetAria', { title: asset.title || asset.id })}
        onClick={(e) => {
          e.stopPropagation()
          onToggleCheck(e)
        }}
        className={`absolute ${
          isVisualTile || isCompact ? 'left-2 top-2' : 'bottom-2 right-2'
        } z-20 flex h-4.5 w-4.5 items-center justify-center rounded-[5px] border transition-opacity cursor-pointer ${
          checked
            ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)] opacity-100'
            : anyChecked
              ? 'border-[var(--line-strong)] bg-[var(--bg-surface)]/95 opacity-95'
              : 'border-[var(--line-strong)] bg-[var(--bg-surface)]/95 opacity-0 group-hover:opacity-100 focus:opacity-100'
        }`}
      >
        {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
      </button>

      {/* Frosted-Glass Hover Action Dock */}
      <AssetCardHoverBar
        asset={asset}
        readOnly={readOnly}
        onOpen={onOpen}
        onQuickRate={onQuickRate}
        onAdvanceStage={onAdvanceStage}
      />

      {/* Interactive Card Surface */}
      <div
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onDoubleClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            onSelect()
            onOpen()
          }
        }}
        className="flex h-full w-full flex-col overflow-hidden text-left cursor-pointer focus:outline-none"
      >
        <AssetCardPreview asset={asset} cardScale={cardScale} density={density} />
      </div>
    </div>
  )
}
