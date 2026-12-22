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
  // One card for every kind (#09): same radius, hairline, lift and selection. An outline keeps the resting shadow.
  const selectionClass = active
    ? 'outline-2 outline-offset-1 outline-[var(--signal)]'
    : checked
      ? 'outline-2 outline-offset-1 outline-[var(--ink)]'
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
      className={`weft-card-interactive at-card at-press group relative flex w-full flex-col overflow-hidden text-left ${selectionClass}`}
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
        aria-pressed={checked}
        className={`weft-tile-check absolute z-20 flex size-4.5 cursor-pointer items-center justify-center rounded-[5px] transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] max-md:size-11 ${
          isVisualTile
            ? 'left-3.5 top-3.5 max-md:left-0 max-md:top-0'
            : isCompact ? 'bottom-2 right-2 max-md:bottom-0 max-md:right-0' : 'bottom-3 right-3.5 max-md:bottom-0 max-md:right-0'
        } ${checked || anyChecked ? 'opacity-100' : 'opacity-0 max-md:opacity-100 group-hover:opacity-100 focus:opacity-100'}`}
      >
        <span aria-hidden="true" className={`flex size-4.5 items-center justify-center rounded-[5px] border ${
          checked ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
            : 'border-[var(--line-control)] bg-[var(--bg-surface)]/95'
        }`}>
          {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
        </span>
      </button>

      {/* Hover tools: over the picture's corner, or above the footer where a header needs that corner. */}
      <AssetCardHoverBar
        asset={asset}
        readOnly={readOnly}
        aboveFooter={(kind === 'document' || kind === 'interactive') && !isCompact}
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
