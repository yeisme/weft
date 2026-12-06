import { useEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetSlot } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { evaluateSlotQA } from './vaultConstants'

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
  const { t } = useI18n()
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
      aria-label={t('slots.pickAsset')}
      className="weft-float absolute left-0 top-full z-30 mt-1.5 w-72 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2.5 text-xs"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {t('slots.pickAsset')} · {slotId}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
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
        className={`mb-2 w-full rounded border px-2 py-1 text-left text-[11px] cursor-pointer ${
          !selectedAssetId
            ? 'border-[var(--info)] bg-[var(--info-bg)] text-[var(--text-primary)]'
            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
        }`}
      >
        {t('slots.unassigned')}
      </button>

      <div className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto">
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
              title={`${asset.title || asset.id} — ${qa.summary}`}
              onClick={() => {
                onSelect(asset.id)
                onClose()
              }}
              className={`group relative flex flex-col overflow-hidden rounded-lg border text-left cursor-pointer ${
                selected
                  ? 'border-[var(--info)] ring-1 ring-[var(--info)]'
                  : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden weft-checkerboard">
                <img
                  src={resolveAssetMediaUrl(asset.id, 'thumb256')}
                  alt={asset.title || asset.id}
                  className="h-full w-full object-contain p-1"
                />
                <span className={`absolute left-1 top-1 h-2 w-2 rounded-full ${dotColor}`} />
                {selected && (
                  <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--info)] text-black">
                    <Check className="h-2.5 w-2.5" />
                  </span>
                )}
              </div>
              <div className="truncate bg-[var(--bg-canvas)] px-1 py-0.5 text-[9px] text-[var(--text-secondary)]">
                {asset.title || asset.id}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
