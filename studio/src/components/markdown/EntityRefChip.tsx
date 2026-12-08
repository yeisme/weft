import { CheckSquare, Hash, Layers } from 'lucide-react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { buildLibraryUrl } from '../../app/router'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import type { NonAssetEntityKind } from './markdownTokens'

export interface EntityRefChipProps {
  kind: NonAssetEntityKind
  entityId: string
  label?: string
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
}

function getEntityTargetUrl(kind: NonAssetEntityKind, entityId: string): string {
  const encoded = encodeURIComponent(entityId)
  if (kind === 'task') return `/tasks?task=${encoded}`
  if (kind === 'topic') return `/topics?topic=${encoded}`
  return `/topics?module=${encoded}`
}

function EntityRefChipView({
  kind,
  entityId,
  label,
  onActivate,
}: {
  kind: NonAssetEntityKind
  entityId: string
  label?: string
  onActivate: () => void
}) {
  const { mbt } = useMdBuildT()
  const displayLabel =
    label?.trim() || (entityId.length > 16 ? `${entityId.slice(0, 12)}…` : entityId)

  const tooltip =
    kind === 'task'
      ? mbt('chip.openTask')
      : kind === 'topic'
        ? mbt('chip.openTopic')
        : mbt('chip.openModule')

  const styleClass =
    kind === 'task'
      ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)]'
      : kind === 'topic'
        ? 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--ink)]'
        : 'border-[var(--line-strong)] bg-[var(--bg-surface)] text-[var(--ink)]'

  return (
    <button
      type="button"
      data-testid={`weft-${kind}-chip-${entityId}`}
      title={`${displayLabel} · ${tooltip}`}
      onClick={(e) => {
        e.stopPropagation()
        onActivate()
      }}
      className={`mx-0.5 inline-flex align-middle items-center gap-1.5 rounded-[6px] border py-0.5 px-1.5 text-[11px] font-medium transition-all duration-150 hover:brightness-95 active:scale-[0.98] cursor-pointer ${styleClass}`}
    >
      {kind === 'task' && <CheckSquare className="h-3 w-3 shrink-0 stroke-[1.75]" />}
      {kind === 'topic' && (
        <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--star)]" aria-hidden="true" />
      )}
      {kind === 'module' && (
        <Layers className="h-3 w-3 shrink-0 stroke-[1.6] text-[var(--ink-2)]" />
      )}
      <span className="max-w-[180px] truncate">{displayLabel}</span>
    </button>
  )
}

function RouterEntityRefChip(props: EntityRefChipProps) {
  const navigate = useNavigate()
  return (
    <EntityRefChipView
      kind={props.kind}
      entityId={props.entityId}
      label={props.label}
      onActivate={() => {
        if (props.onEntityClick) {
          props.onEntityClick(props.kind, props.entityId)
          return
        }
        navigate(getEntityTargetUrl(props.kind, props.entityId))
      }}
    />
  )
}

export function EntityRefChip(props: EntityRefChipProps) {
  const inRouter = useInRouterContext()
  if (inRouter) return <RouterEntityRefChip {...props} />
  return (
    <EntityRefChipView
      kind={props.kind}
      entityId={props.entityId}
      label={props.label}
      onActivate={() => props.onEntityClick?.(props.kind, props.entityId)}
    />
  )
}

export interface TagRefChipProps {
  tag: string
  onTagClick?: (tag: string) => void
}

function TagRefChipView({ tag, onActivate }: { tag: string; onActivate: () => void }) {
  const { mbt } = useMdBuildT()
  return (
    <button
      type="button"
      data-testid={`weft-tag-chip-${tag}`}
      title={mbt('chip.openTag', { tag })}
      onClick={(e) => {
        e.stopPropagation()
        onActivate()
      }}
      className="mx-0.5 inline-flex align-middle items-center gap-0.5 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)] cursor-pointer"
    >
      <Hash className="h-2.5 w-2.5 shrink-0 opacity-65" />
      <span className="max-w-[140px] truncate">{tag}</span>
    </button>
  )
}

function RouterTagRefChip({ tag, onTagClick }: TagRefChipProps) {
  const navigate = useNavigate()
  return (
    <TagRefChipView
      tag={tag}
      onActivate={() => {
        if (onTagClick) {
          onTagClick(tag)
          return
        }
        navigate(buildLibraryUrl({ q: `tag:${tag}` }))
      }}
    />
  )
}

export function TagRefChip(props: TagRefChipProps) {
  const inRouter = useInRouterContext()
  if (inRouter) return <RouterTagRefChip {...props} />
  return (
    <TagRefChipView tag={props.tag} onActivate={() => props.onTagClick?.(props.tag)} />
  )
}
