import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { Compass, Crown, Package } from 'lucide-react'
import { listTemplateDemos, seedOfficialDemos } from '../../api/endpoints/demos'
import { createJob } from '../../api/endpoints/jobs'
import { getRepoFacets } from '../../api/endpoints/repos'
import { listSolutions } from '../../api/endpoints/solutions'
import type {
  RepoDTO,
  SolutionKeyDTO,
  SolutionSummaryDTO,
  TemplateDemoDTO,
} from '../../api/types.gen'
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
import { solutionDetailToSummary } from '../library/galleryHelpers'
import { NewSolutionModal } from '../library/NewSolutionModal'
import { SolutionDrawer, type SolutionDrawerTab } from '../library/SolutionDrawer'
import { AddToDramaModal } from './AddToDramaModal'
import { CreateDemoModal } from './CreateDemoModal'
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
  const [drawerTab, setDrawerTab] = useState<SolutionDrawerTab>('demos')
  const [newModalOpen, setNewModalOpen] = useState(false)
  const [addRemoteOpen, setAddRemoteOpen] = useState(false)
  const [forkTarget, setForkTarget] = useState<SolutionSummaryDTO | null>(null)
  const [dramaTarget, setDramaTarget] = useState<{
    solution: SolutionSummaryDTO
    demo?: TemplateDemoDTO | null
  } | null>(null)
  const [createDemoTarget, setCreateDemoTarget] = useState<{
    key: SolutionKeyDTO
    role?: string
  } | null>(null)
  const [seedingDemos, setSeedingDemos] = useState(false)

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

  const demosQuery = useQuery({
    queryKey: queryKeys.templateDemos({ repo_id: repoId }),
    queryFn: ({ signal }) => listTemplateDemos({ repo_id: repoId }, signal),
    enabled: activeTab === 'local' && Boolean(repoId),
  })

  const handleSeedOfficialDemos = async () => {
    if (writeDisabled || seedingDemos) return
    setSeedingDemos(true)
    try {
      const res = await seedOfficialDemos()
      void qc.invalidateQueries({ queryKey: queryKeys.templateDemosAll })
      pushToast({
        tone: 'success',
        title: t('demos.seededToast', { count: res.items.length }),
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSeedingDemos(false)
    }
  }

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
            {(
              [
                ['local', Compass, t('templates.tabLocal')],
                ['remotes', Crown, t('templates.tabRemotes')],
                ['packs', Package, t('templates.tabPacks')],
              ] as const
            ).map(([tabId, TabIcon, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={activeTab === tabId}
                data-testid={`hub-tab-${tabId}`}
                onClick={() => updateFilters({ tab: tabId })}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-medium transition-all cursor-pointer ${
                  activeTab === tabId
                    ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <TabIcon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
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
            demos={demosQuery.data?.items ?? []}
            demosLoading={demosQuery.isLoading}
            seedingDemos={seedingDemos}
            selectedRowKey={selectedRowKey}
            loading={solutionsQuery.isLoading}
            writeDisabled={writeDisabled}
            onUpdateFilters={updateFilters}
            onRunRepoJob={runRepoJob}
            onSeedOfficialDemos={() => void handleSeedOfficialDemos()}
            onOpenNewTemplate={() => setNewModalOpen(true)}
            onSelect={(sol) => {
              setDrawerTab('prompt')
              setInspectedKey(sol.key)
            }}
            onPreviewDemo={(sol) => {
              setDrawerTab('demos')
              setInspectedKey(sol.key)
            }}
            onRemixDemo={(sol, demo) => setDramaTarget({ solution: sol, demo })}
            onAddDemo={(sol) => setCreateDemoTarget({ key: sol.key, role: 'main' })}
            onOpenDesigner={(sol) => openDesigner(sol.key)}
            onFork={(sol) => setForkTarget(sol)}
            onAddToDrama={(sol) => setDramaTarget({ solution: sol, demo: null })}
          />
        )}
      </div>

      <SolutionDrawer
        solutionKey={inspectedKey}
        initialTab={drawerTab}
        onClose={() => setInspectedKey(null)}
        onOpenDesigner={openDesigner}
        onRemixDemo={(detail, demo) =>
          setDramaTarget({ solution: solutionDetailToSummary(detail), demo })
        }
        onAddDemo={(key, role) => setCreateDemoTarget({ key, role })}
        onRequestFork={(detail) => setForkTarget(solutionDetailToSummary(detail))}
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
        solution={dramaTarget?.solution ?? null}
        remixDemo={dramaTarget?.demo ?? null}
        onClose={() => setDramaTarget(null)}
      />

      <CreateDemoModal
        open={Boolean(createDemoTarget)}
        solutionKey={createDemoTarget?.key ?? null}
        role={createDemoTarget?.role}
        onClose={() => setCreateDemoTarget(null)}
      />
    </div>
  )
}
