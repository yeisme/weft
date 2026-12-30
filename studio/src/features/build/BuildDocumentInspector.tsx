import {ReviewHistory} from '../ai/ReviewHistory'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { CheckSquare, FileText, Hash, LayoutGrid, Link2, type LucideIcon } from 'lucide-react'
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

const GROUPS: readonly { id: BacklinkGroup; label: TranslationKey; Icon: LucideIcon }[] = [
  { id: 'project', label: 'backlinks.kindProject', Icon: FileText },
  { id: 'task', label: 'backlinks.kindTask', Icon: CheckSquare },
  { id: 'topic', label: 'backlinks.kindTopic', Icon: Hash },
  { id: 'canvas', label: 'backlinks.kindCanvas', Icon: LayoutGrid },
  { id: 'other', label: 'backlinks.kindOther', Icon: Link2 },
]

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

/** `[a, "b"]` → `a、b`; any other YAML scalar stays as it is. */
function readableValue(value: string): string {
  const trimmed = value.trim()
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return trimmed || '—'
  return trimmed.slice(1, -1).split(',').map((item) => item.trim().replace(/^["']|["']$/g, '')).filter(Boolean).join(' · ') || '—'
}

function Section({ title, count, aside, testId, children }: { title: string; count?: number; aside?: ReactNode; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} className="px-4 pt-4">
      <h3 className="flex min-h-8 items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)]">
        {title}
        {Boolean(count) && <span data-testid={`${testId}-count`} className="font-normal tabular-nums text-[var(--ink-3)]">{count}</span>}
        {aside && <span className="-mr-2 ml-auto">{aside}</span>}
      </h3>
      {children}
    </section>
  )
}

/** The right panel beside an open document: who points at it, its properties, the files it leans on. What is empty is said once, quietly. */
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
      <div data-testid="build-doc-inspector" className="h-full overflow-y-auto p-4">
        <p data-testid="build-doc-inspector-empty" className="text-[13px] leading-5 text-[var(--ink-2)]">{dt('docInspectorEmpty')}</p>
      </div>
    )
  }

  const items = query.data?.items ?? []
  const quiet = 'text-[13px] leading-5 text-[var(--ink-3)]'
  const row = (item: ProjectBacklinkDTO) => {
    const { Icon } = GROUPS.find((g) => g.id === groupOf(item.source_kind)) ?? GROUPS[4]
    const relation = RELATION_LABEL[item.relation]
    const navigable = isInternalRoute(item.route)
    return (
      <button key={`${item.source_kind}:${item.source_id}:${item.relation}`} type="button" data-testid={`build-doc-backlink-${item.source_kind}-${item.source_id}`} disabled={!navigable}
        title={t('backlinks.open', { title: item.title })} onClick={() => navigable && navigate(item.route)} className="weft-menu-row !items-start !py-1.5 disabled:!opacity-100">
        <Icon size={15} className="mt-[3px]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{item.title}</span>
          <span className="line-clamp-2 text-[12px] leading-[18px] text-[var(--ink-3)]">{[relation ? t(relation) : item.relation, item.excerpt].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    )
  }

  return (
    <div data-testid="build-doc-inspector" data-project-id={doc.projectId} className="h-full min-h-0 overflow-y-auto pb-8">
      <Section testId="build-doc-backlinks" title={t('backlinks.title')} count={query.data?.total ?? items.length}>
        {query.isError ? (
          <p className="flex items-center justify-between gap-2 text-[13px] text-[var(--ink-2)]">
            {t('backlinks.error')}
            <button type="button" data-testid="build-doc-backlinks-retry" onClick={() => void query.refetch()} className="weft-tool !px-2.5">{t('common.refresh')}</button>
          </p>
        ) : query.isLoading ? <p className={quiet}>{t('backlinks.loading')}</p>
          : items.length === 0 ? <p data-testid="build-doc-backlinks-empty" className={quiet}>{t('backlinks.empty')}</p>
          : GROUPS.map(({ id, label }) => {
            const rows = items.filter((item) => groupOf(item.source_kind) === id)
            return rows.length > 0 && (
              <div key={id} data-testid={`build-doc-backlinks-group-${id}`} className="-mx-2 pb-1">
                <div className="px-2 text-[12px] leading-6 text-[var(--ink-3)]">{t(label)} · {rows.length}</div>
                {rows.map(row)}
              </div>
            )
          })}
      </Section>

      <Section testId="build-doc-properties" title={dt('docInspectorProperties')}>
        {doc.frontmatterEntries.length === 0 ? <p data-testid="build-doc-properties-empty" className={quiet}>{dt('docInspectorPropertiesEmpty')}</p> : (
          <dl className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px] leading-6">
            {doc.frontmatterEntries.map((entry) => (
              <div key={entry.key} data-testid={`build-doc-property-${entry.key}`} className="contents">
                <dt className="truncate text-[var(--ink-3)]" title={entry.key}>{entry.key}</dt>
                <dd className="min-w-0 break-words text-[var(--ink)]">{readableValue(entry.value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </Section>

      {doc.linkedAssetsCount > 0 && (
        <Section testId="build-doc-assets" title={dt('headerLinkedAssets')} count={doc.linkedAssetsCount}
          aside={<button type="button" data-testid="build-doc-assets-open" onClick={() => navigate(buildLibraryUrl({ q: `project:${doc.projectId}` }))} className="weft-tool !px-2.5">{dt('docInspectorViewAssets')}</button>}>
          {null}
        </Section>
      )}
        <ReviewHistory target={doc.projectId}/>
    </div>
  )
}
