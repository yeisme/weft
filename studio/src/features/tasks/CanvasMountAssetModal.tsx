import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Search, Star, X } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { resolveAssetMediaKind } from '../vault/media/mediaKind'

export interface CanvasMountAssetModalProps {
  open: boolean
  assets: readonly AssetDTO[]
  onSelect: (asset: AssetDTO) => void
  onClose: () => void
}

export function CanvasMountAssetModal({
  open,
  assets,
  onSelect,
  onClose,
}: CanvasMountAssetModalProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return assets.slice(0, 24)
    return assets
      .filter((a) =>
        `${a.title} ${a.summary ?? ''} ${a.excerpt ?? ''}`.toLowerCase().includes(q),
      )
      .slice(0, 24)
  }, [assets, query])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[4px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-testid="canvas-mount-asset-modal"
        className="w-full max-w-md overflow-hidden rounded-[16px] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <h3 className="text-xs font-semibold text-[var(--ink)]">
            {st('canvas.mountAssetTitle')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="p-3">
          <div className="mb-2.5 flex h-8 items-center gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 focus-within:border-[var(--line-strong)]">
            <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="canvas-mount-asset-search"
              placeholder={st('canvas.mountAssetSearch')}
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
            />
          </div>

          <div className="max-h-72 space-y-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--ink-3)]">
                {st('canvas.mountAssetEmpty')}
              </div>
            ) : (
              filtered.map((asset) => {
                const kind = resolveAssetMediaKind(asset)
                const isVisual = kind === 'image' || kind === 'video'
                return (
                  <button
                    key={asset.id}
                    type="button"
                    data-testid={`canvas-mount-pick-${asset.id}`}
                    onClick={() => {
                      onSelect(asset)
                      onClose()
                    }}
                    className="flex w-full items-center gap-2.5 rounded-[10px] border border-transparent px-2 py-1.5 text-left transition-colors hover:border-[var(--line)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-rail)]">
                      {isVisual ? (
                        <img
                          src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
                          alt={asset.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <FileText className="h-4 w-4 text-[var(--ink-3)]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-[var(--ink)]">
                        {asset.title || asset.id}
                      </div>
                      <div className="truncate text-[10.5px] text-[var(--ink-3)]">
                        {t(`stage.${asset.stage}` as const)}
                      </div>
                    </div>
                    {asset.rating > 0 && (
                      <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-[var(--star)]">
                        <Star className="h-2.5 w-2.5 fill-current" />
                        {asset.rating}
                      </span>
                    )}
                  </button>
                )
              })
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
