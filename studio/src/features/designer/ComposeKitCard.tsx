import { useEffect, useRef, useState } from 'react'
import { Check, Layers, X } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CollectionDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'

interface ComposeKitCardProps {
  kits: CollectionDTO[]
  activeKitName: string | null
  boundAssetIds: string[]
  loadingKit: boolean
  onSelectKit: (collectionId: string) => void | Promise<void>
  onDetachKit: () => void
}

export function ComposeKitCard({
  kits,
  activeKitName,
  boundAssetIds,
  loadingKit,
  onSelectKit,
  onDetachKit,
}: ComposeKitCardProps) {
  const { t } = useI18n()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!popoverOpen) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [popoverOpen])

  const hasBound = boundAssetIds.length > 0 || Boolean(activeKitName)

  return (
    <div
      ref={containerRef}
      data-testid="compose-kit-card"
      className="weft-card relative rounded-2xl p-4 space-y-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
            {t('compose.boundKit')}
          </span>
          {hasBound ? (
            <>
              <span className="text-[var(--text-muted)]/50">·</span>
              <span className="truncate font-medium text-[var(--text-primary)]">
                {activeKitName || `${boundAssetIds.length} slots`}
              </span>
            </>
          ) : (
            <span className="truncate text-[var(--text-secondary)]">
              {t('compose.noKitBound')}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={loadingKit}
          data-testid="compose-change-kit-btn"
          onClick={() => setPopoverOpen((v) => !v)}
          className="shrink-0 rounded-full bg-[var(--bg-elevated)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45 cursor-pointer"
        >
          {hasBound ? t('compose.changeKit') : t('compose.attachKit')}
        </button>
      </div>

      {boundAssetIds.length > 0 && (
        <div className="grid grid-cols-4 gap-2.5">
          {boundAssetIds.slice(0, 4).map((assetId) => (
            <div
              key={assetId}
              className="aspect-square overflow-hidden rounded-xl bg-[var(--bg-canvas)]"
            >
              <img
                src={resolveAssetMediaUrl(assetId, 'thumb256')}
                alt={assetId}
                className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
              />
            </div>
          ))}
        </div>
      )}

      {popoverOpen && (
        <div
          role="dialog"
          data-testid="compose-kit-popover"
          className="weft-glass weft-float absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl p-2 text-xs"
        >
          {kits.length === 0 ? (
            <div className="px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
              {t('compose.noKitsAvailable')}
            </div>
          ) : (
            <div className="max-h-60 space-y-0.5 overflow-y-auto">
              {kits.map((kit) => {
                const selected = activeKitName === kit.name
                return (
                  <button
                    key={kit.id}
                    type="button"
                    onClick={() => {
                      setPopoverOpen(false)
                      void onSelectKit(kit.id)
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/75 hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <span className="truncate">{kit.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {kit.items?.length ?? 0}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 text-[var(--emerald)]" />}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {hasBound && (
            <div className="mt-1.5 border-t border-[var(--border-hairline)] pt-1.5">
              <button
                type="button"
                onClick={() => {
                  setPopoverOpen(false)
                  onDetachKit()
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>{t('compose.detachKit')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
