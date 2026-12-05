import { Copy, ExternalLink, FileCode2, Image as ImageIcon, Lock } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, SolutionSummaryDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'

export type CapsuleResultItem =
  | {
      id: string
      kind: 'solution'
      title: string
      subtitle: string
      refText: string
      route: string
      solution: SolutionSummaryDTO
    }
  | {
      id: string
      kind: 'asset'
      title: string
      subtitle: string
      refText: string
      route: string
      asset: AssetDTO
    }

interface CapsuleResultRowProps {
  item: CapsuleResultItem
  active: boolean
  hostKind: 'browser' | 'mygo'
  onHover: () => void
  onCopyRef: () => void
  onCopyAsset: (assetId: string) => void
  onOpenMain: (route: string) => void
}

export function CapsuleResultRow({
  item,
  active,
  hostKind,
  onHover,
  onCopyRef,
  onCopyAsset,
  onOpenMain,
}: CapsuleResultRowProps) {
  const isRestrictedAsset = item.kind === 'asset' && item.asset.sensitivity === 'restricted'

  return (
    <div
      data-testid={`capsule-item-${item.id}`}
      onMouseEnter={onHover}
      className={`flex items-center gap-2.5 rounded-lg p-2 transition-colors ${
        active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
      }`}
    >
      {/* STRICT PRIVACY: sensitivity=restricted assets NEVER render an <img> in Capsule */}
      {item.kind === 'solution' ? (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]">
          <FileCode2 className="h-4 w-4" />
        </div>
      ) : isRestrictedAsset ? (
        <div
          data-testid={`capsule-redacted-${item.asset.id}`}
          title="Restricted asset thumbnail redacted in Capsule"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber)]"
        >
          <Lock className="h-3.5 w-3.5" />
        </div>
      ) : (
        <div className="h-9 w-9 shrink-0 overflow-hidden rounded-md border border-[var(--border-hairline)] weft-checkerboard">
          <img
            src={resolveAssetMediaUrl(item.asset.id, 'thumb256', hostKind)}
            alt={item.title}
            className="h-full w-full object-contain"
          />
        </div>
      )}

      <button type="button" onClick={onCopyRef} className="min-w-0 flex-1 text-left cursor-pointer">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-medium text-[var(--text-primary)]">
            {item.title}
          </span>
          {isRestrictedAsset && <Badge tone="amber">Restricted</Badge>}
        </div>
        <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
          {item.subtitle}
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-1">
        {item.kind === 'asset' ? (
          <button
            type="button"
            title="Copy image to clipboard"
            aria-label={`Copy asset ${item.asset.id}`}
            onClick={() => onCopyAsset(item.asset.id)}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ImageIcon className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            title="Copy promptrepo:// ref"
            aria-label={`Copy ref ${item.solution.key.id}`}
            onClick={onCopyRef}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          title="Open in Studio"
          aria-label={`Open ${item.title} in Studio`}
          onClick={() => onOpenMain(item.route)}
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
