import { useState } from 'react'
import { ExternalLink, Image as ImageIcon } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useI18n } from '../../i18n'

interface AssetRefChipProps {
  assetId: string
  title?: string
  onInspect?: (assetId: string) => void
}

export function AssetRefChip({ assetId, title, onInspect }: AssetRefChipProps) {
  const { t } = useI18n()
  const [hovered, setHovered] = useState(false)
  const [thumbFailed, setThumbFailed] = useState(false)
  const thumbUrl = resolveAssetMediaUrl(assetId, 'thumb256')
  const previewUrl = resolveAssetMediaUrl(assetId, 'preview1024')
  const cleanTitle = title?.trim()
  const displayLabel =
    cleanTitle || (assetId.length > 16 ? `${assetId.slice(0, 12)}…` : assetId)

  return (
    <span
      className="relative inline-flex align-middle"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        data-testid={`weft-asset-chip-${assetId}`}
        title={cleanTitle ? `${cleanTitle} (weft://asset/${assetId})` : t('markdown.assetPreview')}
        onClick={() => onInspect?.(assetId)}
        className={`mx-0.5 inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--signal-border)] bg-[var(--signal-bg)] py-0.5 pl-1 pr-1.5 text-[11px] font-medium text-[var(--signal)] transition-colors hover:brightness-95 cursor-pointer ${
          cleanTitle ? 'font-sans' : 'font-mono'
        }`}
      >
        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center overflow-hidden rounded-[2px] bg-[var(--bg-canvas)]">
          {!thumbFailed ? (
            <img
              src={thumbUrl}
              alt={cleanTitle || assetId}
              loading="lazy"
              onError={() => setThumbFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <ImageIcon className="h-2.5 w-2.5 text-[var(--signal)]" />
          )}
        </span>
        <span className="max-w-[180px] truncate">{displayLabel}</span>
        <ExternalLink className="h-2.5 w-2.5 opacity-70" />
      </button>

      {hovered && !thumbFailed && (
        <span
          role="tooltip"
          className="weft-popover pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 w-44 -translate-x-1/2 overflow-hidden rounded-[8px] border border-[var(--line-strong)] p-1.5"
        >
          <img
            src={previewUrl}
            alt={cleanTitle || assetId}
            className="aspect-[4/3] w-full rounded-[4px] bg-[var(--bg-canvas)] object-cover"
          />
          <span className="mt-1 block truncate px-1 text-center text-[10px] text-[var(--ink-2)]">
            {cleanTitle || `weft://asset/${assetId}`}
          </span>
        </span>
      )}
    </span>
  )
}
