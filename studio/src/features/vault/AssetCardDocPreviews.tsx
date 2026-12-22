import './editorialCards.css'
import type { AssetDTO, MediaKind } from '../../api/types.gen'
import { getStageColor } from '../../design/stageColors'
import { SourceBadge, useSourceBadge } from './cardHelpers'

/**
 * Compact document tile (148px density): one borderless badge, a two-line title and the stage dot.
 * The framed source pill and second stroke were removed in M18 (#09).
 */
export function CompactDocCardPreview({
  asset,
  kind,
  isCode,
}: {
  asset: AssetDTO
  kind: MediaKind
  isCode: boolean
}) {
  const badge = useSourceBadge(asset, kind, isCode)

  return (
    <div className="relative flex h-full w-full flex-col justify-between gap-1.5 p-2.5">
      <div className="flex items-center justify-between gap-1.5">
        <SourceBadge icon={badge.icon} label={badge.label} mono={badge.mono} />
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: getStageColor(asset.stage) }}
        />
      </div>
      <div className="line-clamp-2 break-words text-[11.5px] font-semibold leading-snug text-[var(--ink)]">
        {asset.title || asset.id}
      </div>
    </div>
  )
}

/** Keep the first topic legible when there is room for only one. */
export function CardTags({ tags, extra = 0 }: { tags: string[]; extra?: number }) {
  if (!tags.length) return null
  return (
    <div className="weft-card-tags flex min-w-0 items-center gap-2 overflow-hidden">
      {tags.map((tag) => <span key={tag} className="truncate" title={tag}>#{tag}</span>)}
      {extra > 0 && <span className="shrink-0 font-mono tabular-nums">+{extra}</span>}
    </div>
  )
}
