import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  CheckSquare,
  FileText,
  Hash,
  Layers,
  LayoutGrid,
  Link2,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import {
  getProjectBacklinks,
  historyQueryKeys,
  type ProjectBacklinkDTO,
} from '../../api/endpoints/changes'
import { buildLibraryUrl } from '../../app/router'
import { useI18n, type TranslationKey } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useUIStore } from '../../state/ui'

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

/** Backend routes are app-internal; anything else (external, protocol-relative) is never navigable. */
function isInternalRoute(route: string): boolean {
  return route.startsWith('/') && !route.startsWith('//')
}

/** `[a, "b"]` → `['a', 'b']`; any other YAML scalar is not a list. */
function parseListValue(value: string): string[] | null {
  const trimmed = value.trim()
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null
  const items = trimmed
    .slice(1, -1)
    .split(',')
    .map((item) => item.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
  return items.length > 0 ? items : null
}

const SECTION_TITLE = 'flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-[var(--ink-3)]'
const COUNT_PILL = 'rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[var(--ink-3)]'

/**
 * The right drawer's Document tab on `/build` (M19). It describes the document that is currently
 * open, read from the UI store's `activeBuildDocument`: backlinks grouped by source kind (click to
 * navigate in-app), a summary of the YAML properties, and the linked-assets count with a shortcut
 * to the Library filtered by this project (`project:<id>`). Backlinks used to be a strip under the
 * editor; moving them here gives that height back to reading.
 */
export function BuildDocumentInspector() {
  const { t } = useI18n()
  const dt = useDocsT()
  const navigate = useNavigate()
  const doc = useUIStore((s) => s.activeBuildDocument)
  const projectId = doc?.projectId ?? ''

  const query = useQuery({
    queryKey: historyQueryKeys.backlinks(projectId),
    queryFn: ({ signal }) => getProjectBacklinks(projectId, signal),
    enabled: Boolean(projectId),
    staleTime: 30_000,
    retry: false,
  })

  if (!doc) {
    return (
      <div data-testid="build-doc-inspector" className="h-full overflow-y-auto p-3">
        <p
          data-testid="build-doc-inspector-empty"
          className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-4 text-[11px] leading-relaxed text-[var(--ink-3)]"
        >
          {dt('docInspectorEmpty')}
        </p>
      </div>
    )
  }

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
    return (
      <button
        key={`${item.source_kind}:${item.source_id}:${item.relation}`}
        type="button"
        data-testid={`build-doc-backlink-${item.source_kind}-${item.source_id}`}
        disabled={!navigable}
        title={t('backlinks.open', { title: item.title })}
        onClick={() => navigable && navigate(item.route)}
        className="group flex w-full items-start gap-2.5 rounded-[9px] border border-transparent px-2 py-1.5 text-left transition-colors hover:border-[var(--line)] hover:bg-[var(--bg-hover)] disabled:cursor-default cursor-pointer"
      >
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-xs font-medium text-[var(--ink)] group-hover:text-[var(--signal)]">{item.title}</span>
            <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[9px] font-medium text-[var(--ink-2)]">
              {relationKey ? t(relationKey) : item.relation}
            </span>
          </span>
          {item.excerpt && <span className="mt-0.5 line-clamp-2 block text-[11px] text-[var(--ink-3)]">{item.excerpt}</span>}
        </span>
      </button>
    )
  }

  return (
    <div data-testid="build-doc-inspector" data-project-id={doc.projectId} className="flex h-full min-h-0 flex-col overflow-y-auto">
      <header className="flex shrink-0 items-center gap-2 border-b border-[var(--line)] px-3 py-2.5">
        <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">{dt('docInspectorLabel')}</div>
          <div data-testid="build-doc-inspector-title" className="truncate text-xs font-semibold text-[var(--ink)]">
            {doc.title.trim() || dt('headerUntitled')}
          </div>
        </div>
      </header>

      <section data-testid="build-doc-backlinks" className="space-y-1.5 border-b border-[var(--line)] px-2 py-3">
        <h3 className={`${SECTION_TITLE} px-1`}>
          <Link2 className="h-3 w-3" />
          <span>{t('backlinks.title')}</span>
          <span data-testid="build-doc-backlinks-count" className={COUNT_PILL}>{total}</span>
          {query.isFetching && <Loader2 className="h-3 w-3 animate-spin" />}
        </h3>
        {query.isError ? (
          <div className="flex items-center justify-between gap-2 px-1 py-2">
            <p className="text-[11px] text-[var(--ink-3)]">{t('backlinks.error')}</p>
            <button
              type="button"
              data-testid="build-doc-backlinks-retry"
              onClick={() => void query.refetch()}
              className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-[var(--signal)] hover:underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              {t('common.refresh')}
            </button>
          </div>
        ) : query.isLoading ? (
          <p className="px-1 py-2 text-[11px] text-[var(--ink-3)]">{t('backlinks.loading')}</p>
        ) : groups.length === 0 ? (
          <p
            data-testid="build-doc-backlinks-empty"
            className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-3 text-[11px] leading-relaxed text-[var(--ink-3)]"
          >
            {t('backlinks.empty')}
          </p>
        ) : (
          groups.map(({ group, rows }) => (
            <div key={group} data-testid={`build-doc-backlinks-group-${group}`}>
              <div className="mb-0.5 px-1 text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">
                {t(GROUP_META[group].label)} · {rows.length}
              </div>
              <div className="space-y-0.5">{rows.map(renderRow)}</div>
            </div>
          ))
        )}
      </section>

      <section data-testid="build-doc-properties" className="space-y-1.5 border-b border-[var(--line)] px-3 py-3">
        <h3 className={SECTION_TITLE}>
          <SlidersHorizontal className="h-3 w-3" />
          <span>{dt('docInspectorProperties')}</span>
          <span className={COUNT_PILL}>{doc.frontmatterEntries.length}</span>
        </h3>
        {doc.frontmatterEntries.length === 0 ? (
          <p
            data-testid="build-doc-properties-empty"
            className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-3 text-[11px] leading-relaxed text-[var(--ink-3)]"
          >
            {dt('docInspectorPropertiesEmpty')}
          </p>
        ) : (
          <dl className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
            {doc.frontmatterEntries.map((entry) => {
              const list = parseListValue(entry.value)
              return (
                <div key={entry.key} data-testid={`build-doc-property-${entry.key}`} className="contents">
                  <dt className="truncate font-mono text-[10px] leading-5 text-[var(--ink-3)]" title={entry.key}>{entry.key}</dt>
                  <dd className="min-w-0 text-[var(--ink)]" title={entry.value}>
                    {list ? (
                      <span className="flex flex-wrap gap-1">
                        {list.map((item) => (
                          <span key={item} className="rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[10px]">{item}</span>
                        ))}
                      </span>
                    ) : (
                      <span className="block break-words leading-5">{entry.value || '—'}</span>
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
        )}
      </section>

      <section data-testid="build-doc-assets" className="flex items-center gap-2 px-3 py-3">
        <h3 className={`${SECTION_TITLE} min-w-0 flex-1`}>
          <Layers className="h-3 w-3" />
          <span className="truncate">{dt('headerLinkedAssets')}</span>
          <span data-testid="build-doc-assets-count" className={COUNT_PILL}>{doc.linkedAssetsCount}</span>
        </h3>
        <button
          type="button"
          data-testid="build-doc-assets-open"
          disabled={doc.linkedAssetsCount === 0}
          onClick={() => navigate(buildLibraryUrl({ q: `project:${doc.projectId}` }))}
          className="inline-flex h-6 shrink-0 items-center rounded-[var(--radius-control-sm)] px-2 text-[11px] font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-default cursor-pointer"
        >
          {dt('docInspectorViewAssets')}
        </button>
      </section>
    </div>
  )
}
