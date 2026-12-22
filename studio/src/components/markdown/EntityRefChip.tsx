import { useContext, useRef } from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { ArrowUpRight, BookOpen, CheckSquare, FileText, Hash, Layers, LayoutGrid, LayoutTemplate } from 'lucide-react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { encodePathSegment, request } from '../../api/client'
import { buildLibraryUrl } from '../../app/router'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { HoverDwellRing } from '../ui/HoverDwellPreview'
import type { NonAssetEntityKind } from './markdownTokens'
import { HOVER_PREVIEW_DELAY_MS, useHoverPreview, type HoverPreviewPlacement } from './useHoverPreview'

const FALLBACK_QUERY_CLIENT = new QueryClient()
const ENTITY_PREVIEW_WIDTH = 248
const ENTITY_PREVIEW_HEIGHT = 118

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
    case 'prototype':
      return `/prototypes/${encoded}`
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
  prototype: 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]',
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
    case 'prototype':
      return <LayoutTemplate className="h-3 w-3 shrink-0 stroke-[1.6]" />
    case 'canvas':
      return <LayoutGrid className="h-3 w-3 shrink-0 stroke-[1.6] text-[var(--ink-2)]" />
    case 'digest':
      return <BookOpen className="h-3 w-3 shrink-0 stroke-[1.6]" />
    case 'tag':
      return <Hash className="h-2.5 w-2.5 shrink-0 opacity-75" />
  }
}

interface EntityPreviewSummary {
  title?: string
  subtitle?: string
  meta?: string
}

async function fetchEntitySummary(
  kind: NonAssetEntityKind,
  entityId: string,
  signal?: AbortSignal,
): Promise<EntityPreviewSummary | null> {
  const seg = encodePathSegment(entityId)
  try {
    if (kind === 'project') {
      const p = await request<{ title?: string; summary?: string; stage?: string }>(`/api/v1/projects/${seg}`, { signal })
      return { title: p.title, subtitle: p.summary, meta: p.stage }
    }
    if (kind === 'prototype') {
      const p = await request<{ title?: string; summary?: string; device_type?: string; artifact_kind?: string }>(`/api/v1/prototypes/${seg}`, { signal })
      return { title: p.title, subtitle: p.summary, meta: p.device_type || p.artifact_kind }
    }
    if (kind === 'task') {
      const t = await request<{ title?: string; description_md?: string; status?: string; priority?: string }>(`/api/v1/tasks/${seg}`, { signal })
      return { title: t.title, subtitle: t.description_md, meta: [t.status, t.priority].filter(Boolean).join(' · ') }
    }
    if (kind === 'topic') {
      const tp = await request<{ name?: string; description?: string; status?: string }>(`/api/v1/topics/${seg}`, { signal })
      return { title: tp.name, subtitle: tp.description, meta: tp.status }
    }
    return null
  } catch {
    return null
  }
}

function EntityPreviewPopover({
  kind,
  entityId,
  displayLabel,
  kindLabel,
  actionLabel,
  placement,
  previewProps,
  onOpen,
}: {
  kind: NonAssetEntityKind
  entityId: string
  displayLabel: string
  kindLabel: string
  actionLabel: string
  placement: HoverPreviewPlacement
  previewProps: { onMouseEnter: () => void; onMouseLeave: () => void }
  onOpen: () => void
}) {
  const ctxQc = useContext(QueryClientContext)
  const fetchable = kind === 'project' || kind === 'prototype' || kind === 'task' || kind === 'topic'
  const query = useQuery(
    {
      queryKey: ['markdown', 'entity-preview', kind, entityId],
      queryFn: ({ signal }) => fetchEntitySummary(kind, entityId, signal),
      enabled: Boolean(ctxQc) && fetchable && Boolean(entityId),
      staleTime: 60_000,
      retry: false,
    },
    ctxQc ?? FALLBACK_QUERY_CLIENT,
  )
  const title = query.data?.title?.trim() || displayLabel
  const subtitle = query.data?.subtitle?.trim()
  const meta = query.data?.meta?.trim()

  return (
    <div
      role="dialog"
      aria-label={title}
      data-testid={`weft-${kind}-preview-${entityId}`}
      {...previewProps}
      tabIndex={-1}
      style={{ top: placement.top, left: placement.left, width: placement.width }}
      className="weft-glass-float weft-popover-enter fixed z-[65] rounded-[12px] border border-[var(--line-strong)] p-2.5 shadow-[var(--shadow-float)]"
    >
      <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-[var(--ink-3)]">
        <span className="inline-flex items-center gap-1">
          <EntityIcon kind={kind} />
          <span>{kindLabel}</span>
        </span>
        {meta ? <span className="truncate font-mono uppercase">{meta}</span> : null}
      </div>
      <div className="mt-1 truncate text-xs font-semibold text-[var(--ink)]">{title}</div>
      {subtitle ? (
        <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-[var(--ink-2)]">{subtitle}</p>
      ) : null}
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-1.5 text-[10px] text-[var(--ink-3)]">
        <span className="truncate font-mono">{entityId}</span>
        <button
          type="button"
          data-testid={`weft-${kind}-preview-open-${entityId}`}
          onClick={(e) => {
            e.stopPropagation()
            onOpen()
          }}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-[6px] px-1.5 py-0.5 font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <span>{actionLabel}</span>
          <ArrowUpRight className="h-2.5 w-2.5" />
        </button>
      </div>
    </div>
  )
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
  const chipRef = useRef<HTMLSpanElement>(null)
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
      case 'prototype':
        return isZh ? '在原型工作台打开' : 'Open in Prototype Workbench'
      case 'canvas':
        return isZh ? '在看板/画布中打开' : 'Open in Canvas Board'
      case 'digest':
        return isZh ? '查看专题摘要' : 'Open topic digest'
      case 'tag':
        return mbt('chip.openTag', { tag: displayLabel })
    }
  })()

  const kindLabel = (() => {
    switch (kind) {
      case 'task': return mbt('mention.kindTask')
      case 'topic': return mbt('mention.kindTopic')
      case 'module': return mbt('mention.kindModule')
      case 'project': return isZh ? '项目' : 'Project'
      case 'prototype': return isZh ? '原型' : 'Prototype'
      case 'canvas': return isZh ? '画布' : 'Canvas'
      case 'digest': return isZh ? '摘要' : 'Digest'
      case 'tag': return mbt('mention.kindTag')
    }
  })()

  const preview = useHoverPreview({
    anchorRef: chipRef,
    width: ENTITY_PREVIEW_WIDTH,
    estimatedHeight: ENTITY_PREVIEW_HEIGHT,
  })

  const popover = preview.open && preview.placement ? (
    <EntityPreviewPopover
      kind={kind}
      entityId={entityId}
      displayLabel={displayLabel}
      kindLabel={kindLabel}
      actionLabel={isZh ? '打开' : 'Open'}
      placement={preview.placement}
      previewProps={preview.previewProps}
      onOpen={() => {
        preview.close()
        onActivate()
      }}
    />
  ) : null

  return (
    <span ref={chipRef} className="relative inline-flex align-baseline" {...preview.anchorProps}>
      <button
        type="button"
        data-testid={`weft-${kind}-chip-${entityId}`}
        title={`${displayLabel} · ${tooltip}`}
        onClick={(e) => {
          e.stopPropagation()
          preview.close()
          onActivate()
        }}
        className={`mx-0.5 inline-flex items-center gap-1.5 rounded-[6px] border py-[2px] px-1.5 text-[11px] font-medium leading-[1.2] transition-[transform,scale,filter] duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:brightness-95 active:scale-[0.98] cursor-pointer ${ENTITY_STYLE[kind]}`}
      >
        <EntityIcon kind={kind} />
        <span className="max-w-[180px] truncate">{displayLabel}</span>
      </button>
      {(preview.dwelling || preview.open) && (
        <span className="pointer-events-none absolute -top-1 -right-0.5 z-10">
          <HoverDwellRing
            active={preview.dwelling}
            open={preview.open}
            dwellMs={HOVER_PREVIEW_DELAY_MS}
            size={12}
            testId={`weft-${kind}-dwell-${entityId}`}
          />
        </span>
      )}
      {popover && typeof document !== 'undefined' ? createPortal(popover, document.body) : popover}
    </span>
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
      className="mx-0.5 inline-flex align-baseline items-center gap-0.5 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-[2px] text-[11px] font-medium leading-[1.2] text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)] cursor-pointer"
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
