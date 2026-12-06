import { useEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetSlot } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { evaluateSlotQA, getSlotLabel, getSlotQASummary } from './vaultConstants'

interface SlotAssetPickerPopoverProps {
  open: boolean
  slotId: AssetSlot
  selectedAssetId: string | null
  assets: AssetDTO[]
  onSelect: (assetId: string | null) => void
  onClose: () => void
}

export function SlotAssetPickerPopover({
  open,
  slotId,
  selectedAssetId,
  assets,
  onSelect,
  onClose,
}: SlotAssetPickerPopoverProps) {
  const { locale, t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose, open])

  if (!open) return null

  const sorted = [
    ...assets.filter((a) => a.slot === slotId),
    ...assets.filter((a) => a.slot !== slotId),
  ]

  return (
    <div
      ref={ref}
      role="dialog"
      data-testid={`slot-asset-picker-${slotId}`}
      aria-label={t('slots.pickAsset')}
      onClick={(e) => e.stopPropagation()}
      className="weft-glass weft-float absolute left-3 right-3 top-14 z-30 mx-auto max-w-xs overflow-hidden rounded-2xl p-3 text-xs"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
          {t('slots.pickAsset')} · {getSlotLabel(slotId, locale)}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close picker"
          className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => {
          onSelect(null)
          onClose()
        }}
        className={`mb-2.5 w-full rounded-xl px-3 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
          !selectedAssetId
            ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
            : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        {t('slots.unassigned')}
      </button>

      <div className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto">
        {sorted.map((asset) => {
          const qa = evaluateSlotQA(slotId, asset)
          const selected = asset.id === selectedAssetId
          const dotColor =
            qa.light === 'pass'
              ? 'bg-[var(--emerald)]'
              : qa.light === 'fail'
                ? 'bg-[var(--danger)]'
                : 'bg-[var(--amber)]'
          return (
            <button
              key={asset.id}
              type="button"
              title={`${asset.title || asset.id} — ${getSlotQASummary(qa, locale)}`}
              onClick={() => {
                onSelect(asset.id)
                onClose()
              }}
              className={`group relative flex flex-col overflow-hidden rounded-xl bg-[var(--bg-canvas)] text-left transition-all cursor-pointer ${
                selected ? 'ring-2 ring-[var(--accent)]' : 'hover:ring-1 hover:ring-white/25'
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden bg-[var(--bg-panel)]">
                <img
                  src={resolveAssetMediaUrl(asset.id, 'thumb256')}
                  alt={asset.title || asset.id}
                  className="h-full w-full object-cover"
                />
                <span className={`absolute left-1.5 top-1.5 h-2 w-2 rounded-full ${dotColor}`} />
                {selected && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)]">
                    <Check className="h-2.5 w-2.5" />
                  </span>
                )}
              </div>
              <div className="truncate px-1.5 py-1 text-[10px] text-[var(--text-secondary)]">
                {asset.title || asset.id}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
