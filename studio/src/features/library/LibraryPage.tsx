import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { LayoutGrid, Search, Table2, X } from 'lucide-react'
import { createJob } from '../../api/endpoints/jobs'
import { getRepoFacets } from '../../api/endpoints/repos'
import { listSolutions } from '../../api/endpoints/solutions'
import type { RepoDTO, SolutionKeyDTO, SolutionSummaryDTO } from '../../api/types.gen'
import {
  buildDesignerUrl,
  parseLibraryUrlParams,
  type LibraryUrlParams,
} from '../../app/router'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { GalleryGrid, getCategoryLabel } from './GalleryGrid'
import { LibraryFilterPopover } from './LibraryFilterPopover'
import { NewSolutionModal } from './NewSolutionModal'
import { SolutionDrawer } from './SolutionDrawer'
import { SolutionTable } from './SolutionTable'

interface ShellContext {
  activeRepoId?: string
  repos: RepoDTO[]
}

const FEATURED_CATEGORIES = ['image', 'video', 'writing', '3d', 'audio', 'design', 'engineering']

export function LibraryPage() {
  const { locale, t } = useI18n()
  const { activeRepoId } = useOutletContext<ShellContext>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const pushToast = useUIStore((s) => s.pushToast)
  const upsertJob = useUIStore((s) => s.upsertJob)
  const setJobsDrawerOpen = useUIStore((s) => s.setJobsDrawerOpen)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const studioActionSignal = useUIStore((s) => s.studioActionSignal)
  const writeDisabled = daemonReadonly || authLocked

  const filters = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])
  const repoId = filters.repo || activeRepoId

  const [inspectedKey, setInspectedKey] = useState<SolutionKeyDTO | null>(null)
  const [newModalOpen, setNewModalOpen] = useState(false)
  const lastSignalSeqRef = useRef(studioActionSignal?.seq ?? 0)

  useEffect(() => {
    if (
      studioActionSignal &&
      studioActionSignal.kind === 'solution-create' &&
      studioActionSignal.seq !== lastSignalSeqRef.current
    ) {
      lastSignalSeqRef.current = studioActionSignal.seq
      setNewModalOpen(true)
    }
  }, [studioActionSignal])

  const facetsQuery = useQuery({
    queryKey: queryKeys.repoFacets(repoId ?? ''),
    queryFn: ({ signal }) => getRepoFacets(repoId!, signal),
    enabled: Boolean(repoId),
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
    enabled: Boolean(repoId),
  })

  const updateFilters = (patch: Partial<LibraryUrlParams>) => {
    const next = new URLSearchParams(searchParams)
    if (repoId && !next.get('repo')) next.set('repo', repoId)
    for (const [k, v] of Object.entries(patch)) {
      if (v && !(k === 'view' && v === 'gallery')) next.set(k, v)
      else next.delete(k)
    }
    setSearchParams(next, { replace: true })
  }

  const resetFilters = () => {
    const next = new URLSearchParams()
    if (repoId) next.set('repo', repoId)
    if (filters.view === 'table') next.set('view', 'table')
    setSearchParams(next, { replace: true })
  }

  const runRepoJob = async (kind: 'validate' | 'build') => {
    if (!repoId) return
    try {
      const job = await createJob(repoId, { kind })
      upsertJob(job)
      setJobsDrawerOpen(true)
      pushToast({
        tone: 'info',
        title:
          locale === 'zh-CN'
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

  if (!repoId) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-xs text-[var(--text-secondary)]">
        {t('library.noRepo')}
      </div>
    )
  }

  const items = solutionsQuery.data?.items ?? []
  const total = solutionsQuery.data?.total ?? items.length
  const totalAll = facets?.categories.reduce((sum, b) => sum + b.count, 0) || total
  const selectedRowKey = inspectedKey
    ? `${inspectedKey.repo}/${inspectedKey.package}/${inspectedKey.id}`
    : undefined

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      <div className="mx-auto max-w-[1600px] px-6 pb-24 pt-20 sm:px-8">
        <section className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => updateFilters({ category: undefined })}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                !filters.category
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('library.allCount', { count: totalAll })}
            </button>

            {categoryPills.map((cat) => {
              const active = filters.category === cat.value
              return (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => updateFilters({ category: active ? undefined : cat.value })}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{getCategoryLabel(cat.value, t)}</span>
                  {cat.count !== undefined && (
                    <span className="ml-1.5 tabular-nums opacity-65">{cat.count}</span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="relative w-52 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={filters.q ?? ''}
                onChange={(e) => updateFilters({ q: e.target.value || undefined })}
                placeholder={t('library.searchPlaceholder')}
                className="weft-well h-9 w-full rounded-full pl-9 pr-8 text-xs placeholder:text-[var(--text-muted)]"
              />
              {filters.q && (
                <button
                  type="button"
                  onClick={() => updateFilters({ q: undefined })}
                  aria-label={t('library.clearSearch')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <LibraryFilterPopover
              facets={facets}
              filters={filters}
              writeDisabled={writeDisabled}
              onUpdateFilters={updateFilters}
              onResetFilters={resetFilters}
              onRunRepoJob={runRepoJob}
            />

            <div
              role="group"
              aria-label="Library view mode"
              className="inline-flex rounded-full bg-[var(--bg-panel)] p-0.5 text-xs"
            >
              <button
                type="button"
                aria-pressed={filters.view !== 'table'}
                onClick={() => updateFilters({ view: 'gallery' })}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                  filters.view !== 'table'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>{t('library.viewGallery')}</span>
              </button>
              <button
                type="button"
                aria-pressed={filters.view === 'table'}
                onClick={() => updateFilters({ view: 'table' })}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                  filters.view === 'table'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>{t('library.viewTable')}</span>
              </button>
            </div>
          </div>
        </section>

        {filters.view === 'table' ? (
          <SolutionTable
            items={items}
            selectedKey={selectedRowKey}
            loading={solutionsQuery.isLoading}
            onSelect={(sol: SolutionSummaryDTO) => setInspectedKey(sol.key)}
            onOpenDesigner={(sol: SolutionSummaryDTO) => openDesigner(sol.key)}
          />
        ) : (
          <GalleryGrid
            repoId={repoId}
            items={items}
            selectedKey={selectedRowKey}
            loading={solutionsQuery.isLoading}
            onSelect={(sol: SolutionSummaryDTO) => setInspectedKey(sol.key)}
            onOpenDesigner={(sol: SolutionSummaryDTO) => openDesigner(sol.key)}
          />
        )}
      </div>

      <SolutionDrawer
        solutionKey={inspectedKey}
        onClose={() => setInspectedKey(null)}
        onOpenDesigner={openDesigner}
      />

      <NewSolutionModal
        open={newModalOpen}
        repoId={repoId}
        facets={facets}
        onClose={() => setNewModalOpen(false)}
        onCreated={(detail) => {
          setNewModalOpen(false)
          void qc.invalidateQueries({ queryKey: queryKeys.solutionsForRepo(repoId) })
          void qc.invalidateQueries({ queryKey: queryKeys.repoFacets(repoId) })
          pushToast({
            tone: 'success',
            title:
              locale === 'zh-CN'
                ? `已创建配方 ${detail.key.package}/${detail.key.id}`
                : `Created ${detail.key.package}/${detail.key.id}`,
          })
          openDesigner(detail.key, detail.roles[0]?.name ?? 'main', 'en')
        }}
        onOpenExisting={(key) => {
          setNewModalOpen(false)
          openDesigner(key)
        }}
      />
    </div>
  )
}
