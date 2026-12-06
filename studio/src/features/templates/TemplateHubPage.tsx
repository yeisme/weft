import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { Compass, Crown, Package } from 'lucide-react'
import { createJob } from '../../api/endpoints/jobs'
import { getRepoFacets } from '../../api/endpoints/repos'
import { listSolutions } from '../../api/endpoints/solutions'
import type { RepoDTO, SolutionKeyDTO, SolutionSummaryDTO } from '../../api/types.gen'
import {
  buildDesignerUrl,
  parseLibraryUrlParams,
  type LibraryUrlParams,
  type TemplateHubTab,
  type TemplateSourceFilter,
} from '../../app/router'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { NewSolutionModal } from '../library/NewSolutionModal'
import { SolutionDrawer } from '../library/SolutionDrawer'
import { AddToDramaModal } from './AddToDramaModal'
import { ForkSolutionModal } from './ForkSolutionModal'
import { LocalTemplatesView } from './LocalTemplatesView'
import { PackHubPanel } from './PackHubPanel'
import { RemoteSourcesView } from './RemoteSourcesView'

interface ShellContext {
  activeRepoId?: string
  repos: RepoDTO[]
}

const FEATURED_CATEGORIES = ['video', 'image', 'writing', 'audio', '3d', 'design', 'engineering']

export function TemplateHubPage() {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const { activeRepoId, repos } = useOutletContext<ShellContext>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const pushToast = useUIStore((s) => s.pushToast)
  const upsertJob = useUIStore((s) => s.upsertJob)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const filters = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])
  const activeTab: TemplateHubTab = filters.tab ?? 'local'
  const sourceFilter: TemplateSourceFilter = filters.source ?? 'all'
  const repoId = filters.repo || activeRepoId

  const [inspectedKey, setInspectedKey] = useState<SolutionKeyDTO | null>(null)
  const [newModalOpen, setNewModalOpen] = useState(false)
  const [addRemoteOpen, setAddRemoteOpen] = useState(false)
  const [forkTarget, setForkTarget] = useState<SolutionSummaryDTO | null>(null)
  const [dramaTarget, setDramaTarget] = useState<SolutionSummaryDTO | null>(null)

  const updateFilters = (patch: Partial<LibraryUrlParams>) => {
    const next = new URLSearchParams(searchParams)
    if (repoId && !next.get('repo')) next.set('repo', repoId)
    for (const [k, v] of Object.entries(patch)) {
      if (
        v &&
        !(k === 'view' && v === 'gallery') &&
        !(k === 'tab' && v === 'local') &&
        !(k === 'source' && v === 'all')
      ) {
        next.set(k, v)
      } else {
        next.delete(k)
      }
    }
    setSearchParams(next, { replace: true })
  }

  useEffect(() => {
    let lastSeq = useUIStore.getState().studioActionSignal?.seq ?? 0
    return useUIStore.subscribe((state) => {
      const sig = state.studioActionSignal
      if (!sig || sig.seq === lastSeq) return
      lastSeq = sig.seq
      if (sig.kind === 'solution-create') setNewModalOpen(true)
      else if (sig.kind === 'remote-add') setAddRemoteOpen(true)
    })
  }, [])

  const facetsQuery = useQuery({
    queryKey: queryKeys.repoFacets(repoId ?? ''),
    queryFn: ({ signal }) => getRepoFacets(repoId!, signal),
    enabled: activeTab === 'local' && Boolean(repoId),
  })

  const solutionsQuery = useQuery({
    queryKey: queryKeys.solutions(repoId ?? '', {
      q: filters.q,
      category: filters.category,
      tag: filters.tag,
      maturity: filters.maturity,
      consumer: filters.consumer,
      modality: filters.modality,
    }),
    queryFn: ({ signal }) =>
      listSolutions(
        repoId!,
        {
          q: filters.q,
          category: filters.category,
          tag: filters.tag,
          maturity: filters.maturity,
          consumer: filters.consumer,
          modality: filters.modality,
        },
        signal,
      ),
    enabled: activeTab === 'local' && Boolean(repoId),
  })

  const runRepoJob = async (kind: 'validate' | 'build') => {
    if (!repoId) return
    try {
      const job = await createJob(repoId, { kind })
      upsertJob(job)
      setJobsDrawerOpen(true)
      pushToast({
        tone: 'info',
        title: isZh
          ? `已启动${kind === 'validate' ? '目录校验' : '索引构建'}任务`
          : `Dispatched ${kind} job`,
        description: job.id,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const openDesigner = (key: SolutionKeyDTO, role = 'main', loc?: string) => {
    navigate(
      buildDesignerUrl({
        repo: key.repo,
        pkg: key.package,
        id: key.id,
        role,
        locale: loc,
        mode: 'compose',
      }),
    )
  }

  const facets = facetsQuery.data
  const categoryPills = useMemo(() => {
    const byVal = new Map((facets?.categories ?? []).map((b) => [b.value, b.count]))
    const ordered: Array<{ value: string; count?: number }> = []
    for (const cat of FEATURED_CATEGORIES) {
      if (byVal.has(cat)) {
        ordered.push({ value: cat, count: byVal.get(cat) })
        byVal.delete(cat)
      }
    }
    for (const [val, count] of byVal.entries()) ordered.push({ value: val, count })
    return ordered
  }, [facets?.categories])

  const allItems = useMemo(() => solutionsQuery.data?.items ?? [], [solutionsQuery.data?.items])
  const filteredItems = useMemo(() => {
    if (sourceFilter === 'all') return allItems
    const activeRepo = repos.find((r) => r.id === repoId)
    const isRemoteRepo = Boolean(activeRepo?.remote_host)
    if (sourceFilter === 'remote') {
      return allItems.filter(
        (s) => isRemoteRepo || (s.tags ?? []).some((tag) => tag.startsWith('remote:')),
      )
    }
    return allItems.filter(
      (s) => !isRemoteRepo && !(s.tags ?? []).some((tag) => tag.startsWith('remote:')),
    )
  }, [allItems, repoId, repos, sourceFilter])

  const totalAll = facets?.categories.reduce((sum, b) => sum + b.count, 0) || allItems.length
  const selectedRowKey = inspectedKey
    ? `${inspectedKey.repo}/${inspectedKey.package}/${inspectedKey.id}`
    : undefined

  return (
    <div data-testid="template-hub-page" className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      <div className="mx-auto max-w-[1520px] space-y-6 px-6 pb-20 pt-5 sm:px-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CreativeIconBadge icon="compass" accent="sky" size="md" />
            <div>
              <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
                {t('templates.title')}
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">{t('templates.subtitle')}</p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label={t('templates.title')}
            className="weft-card inline-flex flex-wrap items-center gap-1 rounded-full p-1 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'local'}
              data-testid="hub-tab-local"
              onClick={() => updateFilters({ tab: 'local' })}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-medium transition-all cursor-pointer ${
                activeTab === 'local'
                  ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              <span>{t('templates.tabLocal')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'remotes'}
              data-testid="hub-tab-remotes"
              onClick={() => updateFilters({ tab: 'remotes' })}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-medium transition-all cursor-pointer ${
                activeTab === 'remotes'
                  ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Crown className="h-3.5 w-3.5" />
              <span>{t('templates.tabRemotes')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'packs'}
              data-testid="hub-tab-packs"
              onClick={() => updateFilters({ tab: 'packs' })}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-medium transition-all cursor-pointer ${
                activeTab === 'packs'
                  ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Package className="h-3.5 w-3.5" />
              <span>{t('templates.tabPacks')}</span>
            </button>
          </div>
        </header>

        {activeTab === 'remotes' ? (
          <RemoteSourcesView
            activeRepoId={repoId}
            writeDisabled={writeDisabled}
            addModalOpen={addRemoteOpen}
            onSetAddModalOpen={setAddRemoteOpen}
          />
        ) : activeTab === 'packs' ? (
          <PackHubPanel writeDisabled={writeDisabled} />
        ) : !repoId ? (
          <div className="weft-card rounded-3xl p-12 text-center text-xs text-[var(--text-secondary)]">
            {t('library.noRepo')}
          </div>
        ) : (
          <LocalTemplatesView
            repoId={repoId}
            facets={facets}
            filters={filters}
            sourceFilter={sourceFilter}
            categoryPills={categoryPills}
            totalAll={totalAll}
            items={filteredItems}
            selectedRowKey={selectedRowKey}
            loading={solutionsQuery.isLoading}
            writeDisabled={writeDisabled}
            onUpdateFilters={updateFilters}
            onRunRepoJob={runRepoJob}
            onOpenNewTemplate={() => setNewModalOpen(true)}
            onSelect={(sol) => setInspectedKey(sol.key)}
            onOpenDesigner={(sol) => openDesigner(sol.key)}
            onFork={(sol) => setForkTarget(sol)}
            onAddToDrama={(sol) => setDramaTarget(sol)}
          />
        )}
      </div>

      <SolutionDrawer
        solutionKey={inspectedKey}
        onClose={() => setInspectedKey(null)}
        onOpenDesigner={openDesigner}
      />

      {repoId && (
        <NewSolutionModal
          open={newModalOpen}
          repoId={repoId}
          facets={facets}
          onClose={() => setNewModalOpen(false)}
          onCreated={(detail) => {
            setNewModalOpen(false)
            void qc.invalidateQueries({ queryKey: queryKeys.solutionsForRepo(repoId) })
            void qc.invalidateQueries({ queryKey: queryKeys.repoFacets(repoId) })
            openDesigner(detail.key, detail.roles[0]?.name ?? 'main', 'en')
          }}
          onOpenExisting={(key) => {
            setNewModalOpen(false)
            openDesigner(key)
          }}
        />
      )}

      <ForkSolutionModal
        open={Boolean(forkTarget)}
        solution={forkTarget}
        repos={repos}
        onClose={() => setForkTarget(null)}
        onForked={(res) => {
          setForkTarget(null)
          void qc.invalidateQueries({ queryKey: queryKeys.solutionsForRepo(res.repo_id) })
          openDesigner({ repo: res.repo_id, package: res.package, id: res.id })
        }}
      />

      <AddToDramaModal
        open={Boolean(dramaTarget)}
        solution={dramaTarget}
        onClose={() => setDramaTarget(null)}
      />
    </div>
  )
}
