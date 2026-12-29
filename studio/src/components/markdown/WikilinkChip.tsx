import { useContext, useRef } from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { listProjects } from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { queryKeys } from '../../state/queryClient'
import { Peek } from './Peek'
import { useHoverPreview } from './useHoverPreview'
import { useHandedOut } from './useNamedAsset'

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

  const card = preview.open && preview.placement ? (
    <Peek
      testId="weft-wikilink-preview" name={project?.title || label} placement={preview.placement} previewProps={preview.previewProps}
      about={project ? project.summary?.trim() || mt('wikilink.noSummary') : t('mdx.wikilinkUnresolved')}
      state={project && <span data-testid="weft-wikilink-stage">{t('mdx.wikilinkProject', { stage: t(`stage.${project.stage}` as const) })}</span>}
    >
      {project?.tags && project.tags.length > 0 && <p data-testid="weft-wikilink-tags">{project.tags.slice(0, 4).map((tag) => `#${tag}`).join('  ')}</p>}
    </Peek>
  ) : null

  return (
    <span ref={chipRef} className="relative inline-flex align-baseline" {...preview.anchorProps}>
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
        className="weft-mention"
      >
        <FileText strokeWidth={1.9} aria-hidden="true" />
        <span>{label}</span>
      </button>
      {card && typeof document !== 'undefined' ? createPortal(card, document.body) : card}
    </span>
  )
}

function RouterWikilink({ target, label }: { target: string; label: string }) {
  const navigate = useNavigate()
  return <WikilinkView target={target} label={label} onNavigate={(to) => navigate(to)} />
}

/** `[[Target|alias]]`: a word that leads to another document, with a look at it when the pointer rests there. */
export function WikilinkChip({ target, label }: { target: string; label: string }) {
  const inRouter = useInRouterContext()
  if (useHandedOut()) return <span data-testid={`weft-wikilink-${target}`} className="weft-mention" data-plain=""><span>{label}</span></span>
  return inRouter ? (
    <RouterWikilink target={target} label={label} />
  ) : (
    <WikilinkView target={target} label={label} />
  )
}
