import { AssetCardPreview } from './AssetCardPreview'
import type { StructuralAssetViewProps } from './AssetLedgerView'

/**
 * Tactile 3D Editorial Card Deck: generous 2–3 column layout giving text/note cards
 * room for 3D Flip & Page-Turn reading, and visual/media cards tactile hover elevation.
 */
export function AssetDeckView({
  items,
  selectedAssetId,
  onSelectAsset,
  onOpenAsset,
  onContextMenuAsset,
  footer,
}: StructuralAssetViewProps) {
  return (
    <div data-testid="library-deck-view" className="min-h-0 flex-1 overflow-auto px-5 py-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((asset) => {
          const active = selectedAssetId === asset.id
          return (
            <div
              key={asset.id}
              data-testid={`deck-card-${asset.id}`}
              onClick={() => onSelectAsset(asset)}
              onDoubleClick={() => onOpenAsset(asset)}
              onContextMenu={(e) => onContextMenuAsset(e, asset)}
              className={`group relative h-[260px] overflow-hidden rounded-[14px] border bg-[var(--bg-surface)] transition-all duration-[var(--dur-fast)] ease-[var(--ease-spring)] hover:-translate-y-1 hover:shadow-[var(--shadow-card-hover)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 cursor-pointer ${
                active
                  ? 'border-[var(--signal)] ring-2 ring-[var(--signal)]/25'
                  : 'border-[var(--line)] hover:border-[var(--line-strong)]'
              }`}
            >
              <AssetCardPreview asset={asset} cardScale="lg" density="hero" frameless={false} />
            </div>
          )
        })}
      </div>
      {footer && <div className="mt-6 flex justify-center">{footer}</div>}
    </div>
  )
}
