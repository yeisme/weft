import { useState } from 'react'
import { ExternalLink, Image as ImageIcon } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useI18n } from '../../i18n'

interface AssetRefChipProps {
  assetId: string
  onInspect?: (assetId: string) => void
}

export function AssetRefChip({ assetId, onInspect }: AssetRefChipProps) {
  const { t } = useI18n()
  const [hovered, setHovered] = useState(false)
  const [thumbFailed, setThumbFailed] = useState(false)
  const thumbUrl = resolveAssetMediaUrl(assetId, 'thumb256')
  const previewUrl = resolveAssetMediaUrl(assetId, 'preview1024')

  return (
    <span
      className="relative inline-flex align-middle"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        data-testid={`weft-asset-chip-${assetId}`}
        title={t('markdown.assetPreview')}
        onClick={() => onInspect?.(assetId)}
        className="mx-0.5 inline-flex items-center gap-1.5 rounded-full border border-[var(--info-border)] bg-[var(--info-bg)] py-0.5 pl-1 pr-2 font-mono text-[11px] font-medium text-[var(--info)] transition-all hover:brightness-110 cursor-pointer"
      >
        <span className="flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-canvas)]">
          {!thumbFailed ? (
            <img
              src={thumbUrl}
              alt={assetId}
              loading="lazy"
              onError={() => setThumbFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <ImageIcon className="h-2.5 w-2.5 text-[var(--info)]" />
          )}
        </span>
        <span className="max-w-[140px] truncate">{assetId}</span>
        <ExternalLink className="h-2.5 w-2.5 opacity-70" />
      </button>

      {hovered && !thumbFailed && (
        <span
          role="tooltip"
          className="weft-glass weft-float pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-44 -translate-x-1/2 overflow-hidden rounded-2xl p-1.5"
        >
          <img
            src={previewUrl}
            alt={assetId}
            className="aspect-[4/3] w-full rounded-xl bg-[var(--bg-canvas)] object-cover"
          />
          <span className="mt-1 block truncate px-1 text-center font-mono text-[10px] text-[var(--text-secondary)]">
            weft://asset/{assetId}
          </span>
        </span>
      )}
    </span>
  )
}
