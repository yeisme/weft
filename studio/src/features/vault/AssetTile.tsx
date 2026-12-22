import { useRef, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { Check } from 'lucide-react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { Spotlight } from '../../components/ui/Spotlight'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import type { TileDensity } from '../../state/libraryZoom'
import type { CardScale } from '../../state/ui'
import { AssetCardHoverBar } from './AssetCardHoverBar'
import { AssetCardPreview } from './AssetCardPreview'
import { attachDragStackGhost } from './DragStackGhost'
import { markInternalDragEnd, writeAssetDragPayload } from './dragPayload'
import { resolveAssetMediaKind } from './media/mediaKind'

export interface AssetTileProps {
  asset: AssetDTO
  active: boolean
  checked: boolean
  anyChecked: boolean
  readOnly?: boolean
  cardScale?: CardScale
  density?: TileDensity
  frameless?: boolean
  height?: number
  /** Multi-selection this tile belongs to (in selection order). Drags then carry every id (#15). */
  dragSelection?: AssetDTO[]
  onSelect: () => void
  onOpen: () => void
  onToggleCheck: (e: ReactMouseEvent) => void
  onQuickRate?: (asset: AssetDTO, rating: number) => void
  onAdvanceStage?: (asset: AssetDTO, nextStage: AssetStage) => void
  onContextMenu?: (e: ReactMouseEvent, asset: AssetDTO) => void
}

function isDragSuppressedTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-weft-no-drag]'))
}

export function AssetTile({
  asset,
  active,
  checked,
  anyChecked,
  readOnly = false,
  cardScale = 'md',
  density,
  frameless = false,
  height,
  dragSelection,
  onSelect,
  onOpen,
  onToggleCheck,
  onQuickRate,
  onAdvanceStage,
  onContextMenu,
}: AssetTileProps) {
  const { lct } = useLibraryCraftT()
  const g = useGalleryT()
  const disposeGhostRef = useRef<(() => void) | null>(null)
  const kind = resolveAssetMediaKind(asset)
  const isVisualTile = kind === 'image' || kind === 'video'
  const isCompact = density === 'compact'
  // Media fills the tile edge-to-edge, so its radius is the tile radius (#09, #10).
  const radiusClass = isCompact ? 'rounded-[10px]' : isVisualTile ? 'rounded-[16px]' : 'rounded-[var(--radius-card)]'

  const ringClass = active && !isVisualTile
    ? 'ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-canvas)]'
    : checked && !isVisualTile
      ? 'ring-2 ring-[var(--ink)]'
      : ''

  const handleDragStart = (e: DragEvent<HTMLDivElement>) => {
    if (isDragSuppressedTarget(e.target)) {
      e.preventDefault()
      return
    }
    const stack = dragSelection?.length ? dragSelection : [asset]
    const ids = stack.map((item) => item.id)
    writeAssetDragPayload(e.dataTransfer, ids, asset.id)
    disposeGhostRef.current?.()
    const ghostStack = [asset, ...stack.filter((item) => item.id !== asset.id)]
    disposeGhostRef.current = attachDragStackGhost(e, ghostStack, g('drag.count', { count: ids.length }))
  }

  const handleDragEnd = () => {
    markInternalDragEnd()
    disposeGhostRef.current?.()
    disposeGhostRef.current = null
  }

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onContextMenu={(e) => onContextMenu?.(e, asset)}
      data-asset-tile="true"
      data-testid={`asset-tile-${asset.id}`}
      data-density={density ?? 'standard'}
      data-selected={active ? 'true' : undefined}
      style={height ? { height } : undefined}
      className={`weft-card-interactive ${isVisualTile ? 'weft-media-tile' : ''} at-paper at-press group relative flex w-full flex-col overflow-hidden bg-[var(--bg-surface)] text-left ${radiusClass} ${ringClass}`}
    >
      <Spotlight />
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
        } z-20 flex h-4.5 w-4.5 items-center justify-center rounded-[5px] border border-[var(--line-control)] transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] cursor-pointer ${
          checked
            ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)] opacity-100'
            : anyChecked
              ? 'bg-[var(--bg-surface)]/95 opacity-95'
              : 'bg-[var(--bg-surface)]/95 opacity-0 group-hover:opacity-100 focus:opacity-100'
        }`}
      >
        {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
      </button>

      {/* Frosted-Glass Hover Action Dock */}
      <AssetCardHoverBar
        asset={asset}
        readOnly={readOnly}
        aboveFooter={kind === 'document' && !isCompact}
        onOpen={onOpen}
        onQuickRate={onQuickRate}
        onAdvanceStage={onAdvanceStage}
      />

      {/* The activation surface and preview controls are siblings so each has its own keyboard action. */}
      <div
        role="button"
        tabIndex={0}
        aria-label={asset.title || asset.id}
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
        className="absolute inset-0 cursor-pointer rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)] focus-visible:shadow-[inset_0_0_0_6px_var(--focus-halo)]"
      />
      <div className="weft-tile-preview pointer-events-none relative flex h-full w-full flex-col overflow-hidden rounded-[inherit]">
        <AssetCardPreview asset={asset} cardScale={cardScale} density={density} frameless={frameless} />
      </div>
    </div>
  )
}
