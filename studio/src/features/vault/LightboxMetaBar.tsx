import type { AssetDTO } from '../../api/types.gen'
import { useGalleryT } from '../../i18n/m18GalleryCopy'

interface LightboxMetaBarProps {
  asset: AssetDTO
  mediaKindLabel: string
  position: { index: number; total: number } | null
  /** Docked in the shell stage: no traffic-light clearance (`weft-lightbox-meta`) is needed. */
  docked?: boolean
}

/** Top-left Quick Look glass bar: position counter, title, pixel size and media kind (#16). */
export function LightboxMetaBar({ asset, mediaKindLabel, position, docked = false }: LightboxMetaBarProps) {
  const g = useGalleryT()
  return (
    <div
      data-testid="lightbox-meta-bar"
      className={`${docked ? '' : 'weft-lightbox-meta '}weft-lightbox-bar weft-glass at-float weft-titlebar-nodrag absolute left-3 top-3 z-10 flex h-9 max-w-[calc(100%-132px)] items-center gap-2 rounded-[8px] px-2.5 text-[11px] text-[var(--ink)] md:max-w-[min(38vw,440px)]`}
    >
      {position && (
        <span
          aria-label={g('lightbox.position', { index: position.index, total: position.total })}
          className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ink-2)]"
        >
          {position.index} / {position.total}
        </span>
      )}
      <span className="min-w-0 truncate font-medium">{asset.title || asset.id}</span>
      {asset.blob?.width && asset.blob?.height && (
        <span className="hidden shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-2)] sm:inline">
          {asset.blob.width}×{asset.blob.height}
        </span>
      )}
      <span className="hidden shrink-0 rounded-[4px] bg-[var(--bg-rail)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] sm:inline">
        {mediaKindLabel}
      </span>
    </div>
  )
}
