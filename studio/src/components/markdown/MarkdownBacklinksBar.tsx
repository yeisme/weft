import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  CheckSquare,
  ChevronRight,
  FileText,
  Hash,
  LayoutGrid,
  Link2,
  Loader2,
  type LucideIcon,
} from 'lucide-react'
import {
  getProjectBacklinks,
  historyQueryKeys,
  type ProjectBacklinkDTO,
} from '../../api/endpoints/changes'
import { useI18n, type TranslationKey } from '../../i18n'

type BacklinkGroup = 'project' | 'task' | 'topic' | 'canvas' | 'other'

const GROUP_ORDER: readonly BacklinkGroup[] = ['project', 'task', 'topic', 'canvas', 'other']

const GROUP_META: Record<BacklinkGroup, { label: TranslationKey; icon: LucideIcon }> = {
  project: { label: 'backlinks.kindProject', icon: FileText },
  task: { label: 'backlinks.kindTask', icon: CheckSquare },
  topic: { label: 'backlinks.kindTopic', icon: Hash },
  canvas: { label: 'backlinks.kindCanvas', icon: LayoutGrid },
  other: { label: 'backlinks.kindOther', icon: Link2 },
}

const RELATION_LABEL: Record<string, TranslationKey> = {
  mention: 'backlinks.relationMention',
  wikilink: 'backlinks.relationWikilink',
  shared_asset: 'backlinks.relationSharedAsset',
}

function groupOf(kind: string): BacklinkGroup {
  if (kind === 'project' || kind === 'task' || kind === 'topic') return kind
  return kind === 'canvas_node' || kind === 'canvas' ? 'canvas' : 'other'
}

/** Backend routes are app-internal; anything else (external, protocol-relative) is ignored. */
function isInternalRoute(route: string): boolean {
  return route.startsWith('/') && !route.startsWith('//')
}

export function MarkdownBacklinksBar({
  projectId,
  className = '',
  toggleSignal = 0,
  onOpenChange,
}: {
  projectId: string
  className?: string
  /** Increment to toggle the panel from outside (e.g. the document status bar). */
  toggleSignal?: number
  onOpenChange?: (open: boolean) => void
}) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const lastSignal = useRef(toggleSignal)

  useEffect(() => {
    if (toggleSignal === lastSignal.current) return
    lastSignal.current = toggleSignal
    setOpen((v) => !v)
  }, [toggleSignal])

  useEffect(() => {
    onOpenChange?.(open)
  }, [onOpenChange, open])

  const query = useQuery({
    queryKey: historyQueryKeys.backlinks(projectId),
    queryFn: ({ signal }) => getProjectBacklinks(projectId, signal),
    enabled: Boolean(projectId),
    staleTime: 30_000,
    retry: false,
  })

  const items = query.data?.items ?? []
  const total = query.data?.total ?? items.length
  const groups = GROUP_ORDER.map((group) => ({
    group,
    rows: items.filter((item) => groupOf(item.source_kind) === group),
  })).filter((entry) => entry.rows.length > 0)

  const renderRow = (item: ProjectBacklinkDTO) => {
    const Icon = GROUP_META[groupOf(item.source_kind)].icon
    const relationKey = RELATION_LABEL[item.relation]
    const navigable = isInternalRoute(item.route)
    const dragKind =
      item.source_kind === 'asset'
        ? 'asset'
        : item.source_kind === 'topic'
          ? 'topic'
          : item.source_kind === 'project'
            ? 'project'
            : item.source_kind === 'task'
              ? 'task'
              : item.source_kind === 'canvas' || item.source_kind === 'canvas_node'
                ? 'canvas'
                : 'project'

    return (
      <button
        key={`${item.source_kind}:${item.source_id}:${item.relation}`}
        type="button"
        draggable
        data-testid={`md-backlink-${item.source_kind}-${item.source_id}`}
        disabled={!navigable}
        title={t('backlinks.open', { title: item.title })}
        onDragStart={(e) => {
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'copy'
            e.dataTransfer.setData(
              'application/x-weft-entity',
              JSON.stringify({ kind: dragKind, id: item.source_id, title: item.title }),
            )
            e.dataTransfer.setData('text/plain', item.title)
          }
        }}
        onClick={() => navigable && navigate(item.route)}
        className="group flex w-full items-start gap-2.5 rounded-[9px] border border-transparent px-2 py-1.5 text-left transition-colors hover:border-[var(--line)] hover:bg-[var(--bg-surface)] disabled:cursor-default cursor-pointer"
      >
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-xs font-medium text-[var(--ink)] group-hover:text-[var(--signal)]">
              {item.title}
            </span>
            <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[9px] font-medium text-[var(--ink-2)]">
              {relationKey ? t(relationKey) : item.relation}
            </span>
          </span>
          {item.excerpt && (
            <span className="mt-0.5 line-clamp-1 block text-[11px] text-[var(--ink-3)]">
              {item.excerpt}
            </span>
          )}
        </span>
      </button>
    )
  }

  return (
    <section
      data-testid="md-backlinks-bar"
      data-open={open ? 'true' : 'false'}
      className={`shrink-0 border-t border-[var(--line)] bg-[var(--bg-canvas)] pb-3 md:pb-20 ${className}`}
    >
      <div className="mx-auto w-full max-w-[820px] px-5">
        <button
          type="button"
          data-testid="md-backlinks-toggle"
          aria-expanded={open}
          title={t('backlinks.toggle')}
          onClick={() => setOpen((v) => !v)}
          className="flex h-8 w-full items-center gap-1.5 text-[11px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
        >
          <ChevronRight
            className={`h-3 w-3 shrink-0 text-[var(--ink-3)] transition-transform ${open ? 'rotate-90' : ''}`}
          />
          <Link2 className="h-3 w-3 shrink-0" />
          <span>{t('backlinks.title')}</span>
          <span
            data-testid="md-backlinks-count"
            className="rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[var(--ink-3)]"
          >
            {total}
          </span>
          {query.isFetching && <Loader2 className="h-3 w-3 animate-spin text-[var(--ink-3)]" />}
        </button>

        {open && (
          <div className="max-h-56 space-y-2 overflow-y-auto pb-3">
            {query.isError ? (
              <p className="px-2 py-3 text-[11px] text-[var(--ink-3)]">{t('backlinks.error')}</p>
            ) : query.isLoading ? (
              <p className="px-2 py-3 text-[11px] text-[var(--ink-3)]">{t('backlinks.loading')}</p>
            ) : groups.length === 0 ? (
              <p
                data-testid="md-backlinks-empty"
                className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-3 text-[11px] leading-relaxed text-[var(--ink-3)]"
              >
                {t('backlinks.empty')}
              </p>
            ) : (
              groups.map(({ group, rows }) => (
                <div key={group} data-testid={`md-backlinks-group-${group}`}>
                  <div className="mb-0.5 px-2 text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">
                    {t(GROUP_META[group].label)} · {rows.length}
                  </div>
                  <div className="space-y-0.5">{rows.map(renderRow)}</div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  )
}
