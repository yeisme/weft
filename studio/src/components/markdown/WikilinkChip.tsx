import { useContext, useRef } from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { Link2 } from 'lucide-react'
import { listProjects } from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { queryKeys } from '../../state/queryClient'
import { WARM_CHIP_CLASS } from './AssetRefChip'
import { useHoverPreview } from './useHoverPreview'

const FALLBACK_QUERY_CLIENT = new QueryClient()
export const WIKILINK_PREVIEW_WIDTH = 248
const WIKILINK_PREVIEW_HEIGHT = 96

export function wikilinkBase(target: string): string {
  return target.split('#')[0].split('^')[0].trim()
}

export function findLinkedProject(items: CreatorProjectDTO[], target: string): CreatorProjectDTO | undefined {
  const wanted = wikilinkBase(target).toLowerCase()
  if (!wanted) return undefined
  return items.find(
    (p) =>
      p.title.trim().toLowerCase() === wanted ||
      p.slug.toLowerCase() === wanted ||
      p.id.toLowerCase() === wanted,
  )
}

function WikilinkView({
  target,
  label,
  onNavigate,
}: {
  target: string
  label: string
  onNavigate?: (to: string) => void
}) {
  const { t } = useI18n()
  const dt = useDocsT()
  const mt = useM20EditorT()
  const ctxQueryClient = useContext(QueryClientContext)
  const chipRef = useRef<HTMLSpanElement>(null)
  const preview = useHoverPreview({
    anchorRef: chipRef,
    width: WIKILINK_PREVIEW_WIDTH,
    estimatedHeight: WIKILINK_PREVIEW_HEIGHT,
  })

  const cachedProjects = ctxQueryClient?.getQueryData<{ items: CreatorProjectDTO[] }>(queryKeys.projectsAll)?.items
  const projectsQuery = useQuery(
    {
      queryKey: queryKeys.projectsAll,
      queryFn: ({ signal }) => listProjects(undefined, signal),
      enabled: Boolean(ctxQueryClient) && preview.open,
      staleTime: 60_000,
      retry: false,
    },
    ctxQueryClient ?? FALLBACK_QUERY_CLIENT,
  )
  const project = findLinkedProject(projectsQuery.data?.items ?? cachedProjects ?? [], target)

  const open = async () => {
    preview.close()
    if (!onNavigate) return
    let match = project
    if (!match && ctxQueryClient) {
      try {
        const list = await ctxQueryClient.query({
          queryKey: queryKeys.projectsAll,
          queryFn: ({ signal }) => listProjects(undefined, signal),
          staleTime: 60_000,
        })
        match = findLinkedProject(list.items, target)
      } catch {
        match = undefined
      }
    }
    onNavigate(
      match ? buildBuildUrl(match.id) : `/search?q=${encodeURIComponent(wikilinkBase(target) || target)}`,
    )
  }

  const card =
    preview.open && preview.placement ? (
      <div
        role="dialog"
        aria-label={project?.title || label}
        data-testid="weft-wikilink-preview"
        {...preview.previewProps}
        tabIndex={-1}
        style={{ top: preview.placement.top, left: preview.placement.left, width: preview.placement.width }}
        className="weft-glass-float fixed z-[65] rounded-[12px] border border-[var(--line-strong)] px-2.5 py-2 shadow-[var(--shadow-float)]"
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="min-w-0 truncate text-[11px] font-semibold text-[var(--ink)]">
            {project?.title || label}
          </div>
          {project && (
            <span
              data-testid="weft-wikilink-stage"
              className="shrink-0 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-1.5 py-px text-[9.5px] font-medium text-[var(--signal)]"
            >
              {t('mdx.wikilinkProject', { stage: t(`stage.${project.stage}` as const) })}
            </span>
          )}
        </div>
        {label !== target && (
          <div className="truncate font-mono text-[10px] text-[var(--ink-3)]">{target}</div>
        )}
        <div className="mt-1 line-clamp-2 text-[10px] leading-snug text-[var(--ink-2)]">
          {project
            ? project.summary?.trim() || mt('wikilink.noSummary')
            : t('mdx.wikilinkUnresolved')}
        </div>
        {project?.tags && project.tags.length > 0 && (
          <div data-testid="weft-wikilink-tags" className="mt-1.5 flex flex-wrap gap-1">
            {project.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[9.5px] text-[var(--ink-2)]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>
    ) : null

  return (
    <span ref={chipRef} className="relative inline-flex align-middle" {...preview.anchorProps}>
      <button
        type="button"
        tabIndex={0}
        data-testid={`weft-wikilink-${target}`}
        title={`${label} · ${t('mdx.wikilinkOpenHint')}`}
        aria-label={dt('wikilinkChipAria', { label })}
        onClick={(e) => {
          e.stopPropagation()
          void open()
        }}
        className={WARM_CHIP_CLASS}
      >
        <Link2 className="h-2.5 w-2.5 shrink-0 text-[var(--ink-3)]" />
        <span className="max-w-[200px] truncate">{label}</span>
      </button>
      {card && typeof document !== 'undefined' ? createPortal(card, document.body) : card}
    </span>
  )
}

function RouterWikilink({ target, label }: { target: string; label: string }) {
  const navigate = useNavigate()
  return <WikilinkView target={target} label={label} onNavigate={(to) => navigate(to)} />
}

/** `[[Target|alias]]` rendered as a warm neutral pill with a delayed glass preview card. */
export function WikilinkChip({ target, label }: { target: string; label: string }) {
  const inRouter = useInRouterContext()
  return inRouter ? (
    <RouterWikilink target={target} label={label} />
  ) : (
    <WikilinkView target={target} label={label} />
  )
}
