import { useContext, useRef } from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { BookOpen, CheckSquare, FileText, Hash, Layers, LayoutGrid, LayoutTemplate, Tag, type LucideIcon } from 'lucide-react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { encodePathSegment, request } from '../../api/client'
import { buildLibraryUrl } from '../../app/router'
import { useI18n } from '../../i18n'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { HoverDwellRing } from '../ui/DwellRing'
import { stripMarkdownToPlainText } from './markdownBlocks'
import type { NonAssetEntityKind } from './markdownTokens'
import { Peek } from './Peek'
import { HOVER_PREVIEW_DELAY_MS, useHoverPreview, type HoverPreviewPlacement } from './useHoverPreview'
import { useHandedOut } from './useNamedAsset'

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

const ICONS: Record<NonAssetEntityKind, LucideIcon> = {
  task: CheckSquare, topic: Hash, module: Layers, project: FileText, prototype: LayoutTemplate, canvas: LayoutGrid, digest: BookOpen, tag: Tag,
}

function EntityIcon({ kind }: { kind: NonAssetEntityKind }) {
  const Icon = ICONS[kind]
  return <Icon strokeWidth={1.9} aria-hidden="true" />
}

const TASK_STATES = { todo: 'tasks.statusTodo', in_progress: 'tasks.statusInProgress', review: 'tasks.statusReview', done: 'tasks.statusDone' } as const
const TOPIC_STATES = { active: 'topics.statusActive', paused: 'topics.statusPaused', archived: 'topics.statusArchived' } as const

interface EntityPreviewSummary {
  title?: string
  subtitle?: string
  /** How far it is, as the service calls it. */
  state?: string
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
      return { title: p.title, subtitle: p.summary, state: p.stage }
    }
    if (kind === 'prototype') {
      const p = await request<{ title?: string; summary?: string }>(`/api/v1/prototypes/${seg}`, { signal })
      return { title: p.title, subtitle: p.summary }
    }
    if (kind === 'task') {
      const t = await request<{ title?: string; description_md?: string; status?: string }>(`/api/v1/tasks/${seg}`, { signal })
      return { title: t.title, subtitle: t.description_md, state: t.status }
    }
    if (kind === 'topic') {
      const tp = await request<{ name?: string; description?: string; status?: string }>(`/api/v1/topics/${seg}`, { signal })
      return { title: tp.name, subtitle: tp.description, state: tp.status }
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
  const { t, locale } = useI18n()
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
  const state = query.data?.state
  const word = !state ? '' : kind === 'project' ? t(`stage.${state}` as 'stage.spark') : kind === 'task' ? t(TASK_STATES[state as keyof typeof TASK_STATES] ?? 'tasks.statusTodo') : kind === 'topic' ? t(TOPIC_STATES[state as keyof typeof TOPIC_STATES] ?? 'topics.statusActive') : ''
  return (
    <Peek
      testId={`weft-${kind}-preview-${entityId}`} name={query.data?.title?.trim() || displayLabel} placement={placement} previewProps={previewProps}
      about={query.data?.subtitle && stripMarkdownToPlainText(query.data.subtitle, locale)} state={[kindLabel, word].filter(Boolean).join(' · ')}
      openLabel={actionLabel} openTestId={`weft-${kind}-preview-open-${entityId}`} onOpen={onOpen}
    />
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
        return isZh ? '打开文档' : 'Open document'
      case 'prototype':
        return isZh ? '打开原型' : 'Open prototype'
      case 'canvas':
        return isZh ? '打开画布' : 'Open canvas'
      case 'digest':
        return isZh ? '打开这份简报' : 'Open digest'
      case 'tag':
        return mbt('chip.openTag', { tag: displayLabel })
    }
  })()

  const kindLabel = (() => {
    switch (kind) {
      case 'task': return mbt('mention.kindTask')
      case 'topic': return mbt('mention.kindTopic')
      case 'module': return mbt('mention.kindModule')
      case 'project': return isZh ? '文档' : 'Document'
      case 'prototype': return isZh ? '原型' : 'Prototype'
      case 'canvas': return isZh ? '画布' : 'Canvas'
      case 'digest': return isZh ? '简报' : 'Digest'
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
        className="weft-mention"
      >
        <EntityIcon kind={kind} />
        <span>{displayLabel}</span>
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
  if (useHandedOut()) return <span data-testid={`weft-${props.kind}-chip-${props.entityId}`} className="weft-mention" data-plain=""><span>{props.label?.trim() || props.entityId}</span></span>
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
      className="weft-mention" data-tag=""
    >
      <span>#{tag}</span>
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
  if (useHandedOut()) return <span data-testid={`weft-tag-chip-${props.tag}`} className="weft-mention" data-tag="" data-plain=""><span>#{props.tag}</span></span>
  if (inRouter) return <RouterTagRefChip {...props} />
  return (
    <TagRefChipView tag={props.tag} onActivate={() => props.onTagClick?.(props.tag)} />
  )
}
