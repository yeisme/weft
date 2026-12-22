import { useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Folder } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CollectionDTO } from '../../api/types.gen'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import './fanningFolder.css'

export type CollectionWithPreviews = CollectionDTO & {
  preview_asset_ids?: string[]
}

/**
 * Safely reads up to 3 preview asset IDs from a CollectionDTO (supporting backend Wave 1
 * `preview_asset_ids`, falling back to `items`, and returning `[]` when absent).
 */
export function extractFolderPreviewIds(collection?: CollectionWithPreviews | null): string[] {
  if (!collection) return []
  const fromPreviews = Array.isArray(collection.preview_asset_ids)
    ? collection.preview_asset_ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  if (fromPreviews.length > 0) return fromPreviews.slice(0, 3)

  const fromItems = Array.isArray(collection.items)
    ? collection.items.map((item) => item.asset_id).filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  return fromItems.slice(0, 3)
}

export interface FanningFolderCardProps {
  name: string
  subtitle?: string
  count?: number
  color?: string
  icon?: ReactNode
  previewAssetIds?: readonly string[]
  /** `card` renders a full subfolder card; `compact` fits PinnedSpacesGrid 2x2 tiles. */
  variant?: 'card' | 'compact'
  /** Optional React Router destination (renders `<Link>` for PinnedSpacesGrid). */
  to?: string
  active?: boolean
  dropActive?: boolean
  justDropped?: boolean
  draggable?: boolean
  testId?: string
  className?: string
  trailingAction?: ReactNode
  onClick?: () => void
  onDragStart?: (e: DragEvent<HTMLElement>) => void
  onDragEnd?: () => void
  onDragOver?: (e: DragEvent<HTMLElement>) => void
  onDragLeave?: () => void
  onDrop?: (e: DragEvent<HTMLElement>) => void
}

export function FanningFolderCard({
  name,
  subtitle,
  count,
  color,
  icon,
  previewAssetIds = [],
  variant = 'card',
  to,
  active = false,
  dropActive = false,
  justDropped = false,
  draggable = false,
  testId,
  className = '',
  trailingAction,
  onClick,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}: FanningFolderCardProps) {
  const gc = useGalleryCraftT()
  const [failedIds, setFailedIds] = useState<Record<string, true>>({})

  const validPreviewIds = previewAssetIds.filter((id) => id && !failedIds[id]).slice(0, 3)
  const hasRealPreviews = validPreviewIds.length > 0
  const sheetCount = hasRealPreviews ? validPreviewIds.length : 2
  const compact = variant === 'compact'

  const style: CSSProperties = {
    ...(color ? { '--folder-tint': color, '--space-ink': color } : {}),
  } as CSSProperties

  const pocket = (
    <div
      className="weft-fan-stage"
      data-empty-sheets={hasRealPreviews ? undefined : 'true'}
      data-preview-count={validPreviewIds.length}
      aria-hidden="true"
    >
      <div className="weft-fan-back" />
      <div className="weft-fan-sheets">
        {hasRealPreviews
          ? validPreviewIds.map((assetId, idx) => (
              <div
                key={assetId}
                data-testid={`fanning-sheet-${idx}`}
                data-sheet-index={idx}
                data-sheet-count={sheetCount}
                className="weft-fan-sheet"
              >
                <img
                  src={resolveAssetMediaUrl(assetId, 'thumb256')}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  onError={() => setFailedIds((prev) => (prev[assetId] ? prev : { ...prev, [assetId]: true }))}
                  className="h-full w-full object-cover"
                />
              </div>
            ))
          : [0, 1].map((idx) => (
              <div
                key={`blank-${idx}`}
                data-testid={`fanning-blank-sheet-${idx}`}
                data-sheet-index={idx}
                data-sheet-count={2}
                className="weft-fan-sheet weft-fan-sheet-blank"
              />
            ))}
      </div>
      <div className="weft-fan-flap flex items-end justify-between px-2 pb-1.5">
        {!compact && (
          <span
            className="flex h-4 w-4 items-center justify-center text-[var(--folder-tint)]"
            style={color ? { color } : undefined}
          >
            {icon ?? <Folder className="h-3.5 w-3.5" />}
          </span>
        )}
        {!compact && !hasRealPreviews && (
          <span className="truncate text-[length:var(--text-micro)] leading-[var(--leading-micro)] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
            {gc('folder.emptySheet')}
          </span>
        )}
      </div>
    </div>
  )

  if (compact && to) {
    return (
      <Link
        to={to}
        data-testid={testId}
        data-drop-active={dropActive ? 'true' : undefined}
        data-just-dropped={justDropped ? 'true' : undefined}
        aria-current={active ? 'page' : undefined}
        onClick={onClick}
        style={style}
        className={`weft-rail-tile weft-fan-card weft-fan-compact group flex min-h-[72px] min-w-0 flex-col justify-between rounded-[12px] px-2.5 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${className}`.trim()}
      >
        <div className="flex items-start justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="flex shrink-0 items-center text-[var(--space-ink)]">
              {icon ?? <Folder className="h-3.5 w-3.5" />}
            </span>
            {pocket}
          </div>
          {count !== undefined && (
            <span className="truncate font-mono text-[length:var(--text-emph)] leading-none font-medium tabular-nums text-[var(--ink)]">
              {count.toLocaleString()}
            </span>
          )}
        </div>
        <span className="truncate text-[length:var(--text-ui)] leading-[var(--leading-ui)] font-medium text-[var(--ink-2)]">
          {name}
        </span>
      </Link>
    )
  }

  return (
    <div
      data-testid={testId}
      data-drop-active={dropActive ? 'true' : undefined}
      data-just-dropped={justDropped ? 'true' : undefined}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={(e) => {
        if (e.target instanceof Element && e.target.closest('button')) return
        onClick?.()
      }}
      style={style}
        className={`weft-fan-card at-stack at-press group relative flex flex-col gap-2 rounded-[var(--radius-card,14px)] border px-2.5 pt-2.5 pb-2 transition-colors ${
        dropActive
          ? 'border-[var(--signal)] bg-[var(--signal-bg)]'
          : 'border-[var(--line)] bg-[var(--bg-surface)] hover:border-[var(--line-strong)]'
      } ${className}`.trim()}
    >
      <button
        type="button"
        aria-label={gc('folder.openAria', { name })}
        onClick={onClick}
        className="flex w-full cursor-pointer flex-col gap-2 rounded-[var(--radius-control,10px)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:shadow-[0_0_0_4px_var(--focus-halo)]"
      >
        {pocket}
        <div className={`min-w-0 px-0.5 ${trailingAction ? 'pr-7' : ''}`}>
          <div className="truncate text-[length:var(--text-ui)] leading-[var(--leading-ui)] font-medium text-[var(--ink)]">
            {name}
          </div>
          {subtitle && (
            <div className="truncate font-mono text-[length:var(--text-micro)] leading-[var(--leading-micro)] tabular-nums text-[var(--ink-3)]">
              {subtitle}
            </div>
          )}
        </div>
      </button>

      {trailingAction && (
        <div className="absolute right-2 bottom-2 z-[5] flex items-center">{trailingAction}</div>
      )}

      {dropActive && (
        <div
          data-testid="fanning-folder-drop-hint"
          className="pointer-events-none truncate rounded-full bg-[var(--signal)] px-2 py-0.5 text-center text-[length:var(--text-micro)] leading-[var(--leading-micro)] font-semibold text-[var(--signal-fg)]"
        >
          {gc('folder.dropHint', { name })}
        </div>
      )}
    </div>
  )
}
