import { ArrowUpRight, FolderKanban, Images, Layers } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CollectionDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'

interface CollectionRailProps {
  collections: CollectionDTO[]
  activeCollectionId?: string
  totalAssetsCount?: number
  onSelectCollection: (collectionId: string | undefined) => void
  onOpenKitInBoard: (collectionId: string) => void
}

export function CollectionRail({
  collections,
  activeCollectionId,
  totalAssetsCount,
  onSelectCollection,
  onOpenKitInBoard,
}: CollectionRailProps) {
  const { t } = useI18n()

  return (
    <aside
      data-testid="vault-collection-rail"
      className="hidden w-56 shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-panel)] md:flex"
    >
      <div className="border-b border-[var(--border-hairline)] p-2.5">
        <button
          type="button"
          onClick={() => onSelectCollection(undefined)}
          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
            !activeCollectionId
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Images className="h-3.5 w-3.5" />
            {t('vault.allAssets')}
          </span>
          {totalAssetsCount !== undefined && (
            <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
              {totalAssetsCount}
            </span>
          )}
        </button>
      </div>

      <div className="flex items-center justify-between px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        <span className="flex items-center gap-1.5">
          <FolderKanban className="h-3 w-3" />
          {t('vault.collections')}
        </span>
        <span className="font-mono">{collections.length}</span>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-2.5 pb-4">
        {collections.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-hairline)] p-3 text-[11px] text-[var(--text-muted)]">
            {t('vault.noCollections')}
          </div>
        ) : (
          collections.map((col) => {
            const active = activeCollectionId === col.id
            const items = col.items ?? []
            const previewAssetIds = items.slice(0, 4).map((it) => it.asset_id)
            const isKit = col.kind === 'subject_kit'

            return (
              <div
                key={col.id}
                data-testid={`collection-card-${col.id}`}
                className={`group overflow-hidden rounded-xl border transition-all ${
                  active
                    ? 'border-[var(--info)] bg-[var(--bg-elevated)] ring-1 ring-[var(--info)]/40'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectCollection(active ? undefined : col.id)}
                  className="block w-full text-left cursor-pointer"
                >
                  {/* Cosmos-style 2x2 Thumbnail Stack Preview */}
                  <div className="grid aspect-[16/10] grid-cols-2 grid-rows-2 gap-0.5 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] p-0.5">
                    {[0, 1, 2, 3].map((slotIdx) => {
                      const assetId = previewAssetIds[slotIdx]
                      return (
                        <div
                          key={slotIdx}
                          className={`overflow-hidden rounded-sm ${
                            assetId ? 'weft-checkerboard' : 'bg-[var(--bg-elevated)]/60'
                          }`}
                        >
                          {assetId && (
                            <img
                              src={resolveAssetMediaUrl(assetId, 'thumb256')}
                              alt=""
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>

                  <div className="space-y-1 p-2">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {col.name}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                        {items.length}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <Badge tone={isKit ? 'info' : 'neutral'}>
                        {isKit && <Layers className="h-2.5 w-2.5" />}
                        {col.kind}
                      </Badge>
                    </div>
                  </div>
                </button>

                {isKit && (
                  <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-panel)]/70 px-2 py-1">
                    <button
                      type="button"
                      onClick={() => onOpenKitInBoard(col.id)}
                      className="inline-flex w-full items-center justify-between text-[10px] font-medium text-[var(--info)] hover:underline cursor-pointer"
                    >
                      <span>{t('vault.openInBoard')}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </aside>
  )
}
