import { BookOpen, CheckSquare, FileText, Hash, Layers, LayoutGrid } from 'lucide-react'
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

export function getEntityTargetUrl(kind: NonAssetEntityKind, entityId: string): string {
  const encoded = encodeURIComponent(entityId)
  switch (kind) {
    case 'task':
      return `/tasks?task=${encoded}`
    case 'topic':
      return `/topics?topic=${encoded}`
    case 'module':
      return `/topics?module=${encoded}`
    case 'project':
      return `/build?project=${encoded}`
    case 'canvas':
      return `/tasks?board=${encoded}`
    case 'digest':
      return `/topics?digest=${encoded}`
    case 'tag':
      return buildLibraryUrl({ q: `tag:${entityId}` })
  }
}

const ENTITY_STYLE: Record<NonAssetEntityKind, string> = {
  task: 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)]',
  topic: 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--ink)]',
  module: 'border-[var(--line-strong)] bg-[var(--bg-surface)] text-[var(--ink)]',
  project: 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]',
  canvas: 'border-[var(--line-strong)] bg-[var(--bg-surface)] text-[var(--ink)]',
  digest: 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]',
  tag: 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)]',
}

function EntityIcon({ kind }: { kind: NonAssetEntityKind }) {
  switch (kind) {
    case 'task':
      return <CheckSquare className="h-3 w-3 shrink-0 stroke-[1.75]" />
    case 'topic':
      return <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--star)]" aria-hidden="true" />
    case 'module':
      return <Layers className="h-3 w-3 shrink-0 stroke-[1.6] text-[var(--ink-2)]" />
    case 'project':
      return <FileText className="h-3 w-3 shrink-0 stroke-[1.6]" />
    case 'canvas':
      return <LayoutGrid className="h-3 w-3 shrink-0 stroke-[1.6] text-[var(--ink-2)]" />
    case 'digest':
      return <BookOpen className="h-3 w-3 shrink-0 stroke-[1.6]" />
    case 'tag':
      return <Hash className="h-2.5 w-2.5 shrink-0 opacity-75" />
  }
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
  const { isZh, mbt } = useMdBuildT()
  const displayLabel =
    label?.trim() || (entityId.length > 16 ? `${entityId.slice(0, 12)}…` : entityId)

  const tooltip = (() => {
    switch (kind) {
      case 'task':
        return mbt('chip.openTask')
      case 'topic':
        return mbt('chip.openTopic')
      case 'module':
        return mbt('chip.openModule')
      case 'project':
        return isZh ? '在创作台打开项目' : 'Open project in Build'
      case 'canvas':
        return isZh ? '在看板/画布中打开' : 'Open in Canvas Board'
      case 'digest':
        return isZh ? '查看专题摘要' : 'Open topic digest'
      case 'tag':
        return mbt('chip.openTag', { tag: displayLabel })
    }
  })()

  return (
    <button
      type="button"
      data-testid={`weft-${kind}-chip-${entityId}`}
      title={`${displayLabel} · ${tooltip}`}
      onClick={(e) => {
        e.stopPropagation()
        onActivate()
      }}
      className={`mx-0.5 inline-flex align-middle items-center gap-1.5 rounded-[6px] border py-0.5 px-1.5 text-[11px] font-medium transition-all duration-150 hover:brightness-95 active:scale-[0.98] cursor-pointer ${ENTITY_STYLE[kind]}`}
    >
      <EntityIcon kind={kind} />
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
