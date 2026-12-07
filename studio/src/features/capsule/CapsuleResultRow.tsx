import { ExternalLink, Image as ImageIcon, Lock } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'

function thumbUrlFor(assetId: string, hostKind: 'browser' | 'mygo'): string {
  const id = encodeURIComponent(assetId)
  return hostKind === 'mygo'
    ? `/media/${id}/thumb256`
    : `/api/v1/vault/assets/${id}/content?variant=thumb256`
}

interface CapsuleResultRowProps {
  asset: AssetDTO
  active: boolean
  hostKind: 'browser' | 'mygo'
  onHover: () => void
  onCopyRef: () => void
  onCopyAsset: (assetId: string) => void
  onOpenMain: (route: string) => void
}

export function CapsuleResultRow({
  asset,
  active,
  hostKind,
  onHover,
  onCopyRef,
  onCopyAsset,
  onOpenMain,
}: CapsuleResultRowProps) {
  const isRestricted = asset.sensitivity === 'restricted'
  const route = `/library?asset=${encodeURIComponent(asset.id)}`

  return (
    <div
      data-testid={`capsule-item-${asset.id}`}
      onMouseEnter={onHover}
      className={`flex items-center gap-2 rounded-[6px] p-1.5 transition-colors ${
        active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
      }`}
    >
      {/* STRICT PRIVACY: sensitivity=restricted assets NEVER render an <img> in Capsule */}
      {isRestricted ? (
        <div
          data-testid={`capsule-redacted-${asset.id}`}
          title="Restricted asset thumbnail redacted"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[5px] border border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]"
        >
          <Lock className="h-3.5 w-3.5" />
        </div>
      ) : (
        <div className="h-8 w-8 shrink-0 overflow-hidden rounded-[5px] border border-[var(--line)] weft-checkerboard">
          <img
            src={thumbUrlFor(asset.id, hostKind)}
            alt={asset.title || asset.id}
            className="h-full w-full object-cover"
          />
        </div>
      )}

      <button type="button" onClick={onCopyRef} className="min-w-0 flex-1 text-left cursor-pointer">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-medium text-[var(--ink)]">
            {asset.title || asset.id}
          </span>
          {isRestricted && (
            <span className="rounded-[3px] bg-[var(--star-bg)] px-1 py-0.2 text-[9px] font-medium text-[var(--star)]">
              Restricted
            </span>
          )}
        </div>
        <div className="truncate font-mono text-[10px] text-[var(--ink-3)]">
          {asset.stage} · {asset.source_type}
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          title="Copy asset image"
          aria-label={`Copy asset ${asset.id}`}
          onClick={() => onCopyAsset(asset.id)}
          className="rounded-[4px] p-1 text-[var(--ink-2)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)] cursor-pointer"
        >
          <ImageIcon className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Open in Weft"
          aria-label={`Open ${asset.title || asset.id} in Weft`}
          onClick={() => onOpenMain(route)}
          className="rounded-[4px] p-1 text-[var(--ink-2)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)] cursor-pointer"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
