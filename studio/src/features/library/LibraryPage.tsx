import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Hammer, LayoutGrid, Plus, Search, Table2, X } from 'lucide-react'
import { createJob } from '../../api/endpoints/jobs'
import { getRepoFacets } from '../../api/endpoints/repos'
import { listSolutions } from '../../api/endpoints/solutions'
import type { RepoDTO, SolutionKeyDTO, SolutionSummaryDTO } from '../../api/types.gen'
import {
  buildDesignerUrl,
  parseLibraryUrlParams,
  type LibraryUrlParams,
} from '../../app/router'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { FacetBar } from './FacetBar'
import { GalleryGrid } from './GalleryGrid'
import { NewSolutionModal } from './NewSolutionModal'
import { SolutionDrawer } from './SolutionDrawer'
import { SolutionTable } from './SolutionTable'

interface ShellContext {
  activeRepoId?: string
  repos: RepoDTO[]
}

export function LibraryPage() {
  const { t } = useI18n()
  const { activeRepoId } = useOutletContext<ShellContext>()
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
  const repoId = filters.repo || activeRepoId

  const [inspectedKey, setInspectedKey] = useState<SolutionKeyDTO | null>(null)
  const [newModalOpen, setNewModalOpen] = useState(false)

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
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setSearchParams(next, { replace: true })
  }

  const resetFilters = () => {
    const next = new URLSearchParams()
    if (repoId) next.set('repo', repoId)
    setSearchParams(next, { replace: true })
  }

  const runRepoJob = async (kind: 'validate' | 'build') => {
    if (!repoId) return
    try {
      const job = await createJob(repoId, { kind })
      upsertJob(job)
      setJobsDrawerOpen(true)
      pushToast({ tone: 'info', title: `Dispatched ${kind} job`, description: job.id })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: `Unable to start ${kind}`,
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const openDesigner = (key: SolutionKeyDTO, role = 'main', locale = 'en') => {
    navigate(
      buildDesignerUrl({
        repo: key.repo,
        pkg: key.package,
        id: key.id,
        role,
        locale,
        mode: 'prompt',
      }),
    )
  }

  const activeChips = useMemo(() => {
    const chips: Array<{ key: keyof LibraryUrlParams; label: string }> = []
    if (filters.category) chips.push({ key: 'category', label: `category:${filters.category}` })
    if (filters.maturity) chips.push({ key: 'maturity', label: `maturity:${filters.maturity}` })
    if (filters.modality) chips.push({ key: 'modality', label: `modality:${filters.modality}` })
    if (filters.consumer) chips.push({ key: 'consumer', label: `consumer:${filters.consumer}` })
    if (filters.tag) chips.push({ key: 'tag', label: filters.tag })
    return chips
  }, [filters])

  if (!repoId) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--text-secondary)]">
        {t('library.noRepo')}
      </div>
    )
  }

  const items = solutionsQuery.data?.items ?? []
  const total = solutionsQuery.data?.total ?? items.length
  const selectedRowKey = inspectedKey
    ? `${inspectedKey.repo}/${inspectedKey.package}/${inspectedKey.id}`
    : undefined

  return (
    <div className="flex h-full min-h-0">
      <FacetBar
        facets={facetsQuery.data}
        loading={facetsQuery.isLoading}
        filters={filters}
        onChangeFilter={updateFilters}
        onResetFilters={resetFilters}
      />

      <section className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2.5">
          <div className="flex min-w-[240px] flex-1 items-center gap-2">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={filters.q ?? ''}
                onChange={(e) => updateFilters({ q: e.target.value || undefined })}
                placeholder={t('library.searchPlaceholder')}
                className="h-7 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {filters.q && (
                <button
                  type="button"
                  onClick={() => updateFilters({ q: undefined })}
                  aria-label={t('library.clearSearch')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {total} {total === 1 ? t('library.solutionSingular') : t('library.solutionPlural')}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label="Library view mode"
              className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 text-[11px]"
            >
              <button
                type="button"
                aria-pressed={filters.view !== 'gallery'}
                onClick={() => updateFilters({ view: undefined })}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium cursor-pointer ${
                  filters.view !== 'gallery'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Table2 className="h-3 w-3" />
                {t('library.viewTable')}
              </button>
              <button
                type="button"
                aria-pressed={filters.view === 'gallery'}
                onClick={() => updateFilters({ view: 'gallery' })}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium cursor-pointer ${
                  filters.view === 'gallery'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid className="h-3 w-3" />
                {t('library.viewGallery')}
              </button>
            </div>

            <Button variant="secondary" size="sm" onClick={() => void runRepoJob('validate')}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t('library.validate')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={writeDisabled}
              onClick={() => void runRepoJob('build')}
            >
              <Hammer className="h-3.5 w-3.5" />
              {t('library.buildCatalog')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={writeDisabled}
              onClick={() => setNewModalOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              {t('library.newSolution')}
            </Button>
          </div>
        </div>

        {/* Active filter chips */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-1.5">
            {activeChips.map((chip) => (
              <Badge key={chip.key} tone="info" className="font-mono">
                {chip.label}
                <button
                  type="button"
                  onClick={() => updateFilters({ [chip.key]: undefined })}
                  aria-label={`Remove ${chip.label}`}
                  className="ml-0.5 hover:opacity-75 cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </Badge>
            ))}
          </div>
        )}

        {filters.view === 'gallery' ? (
          <GalleryGrid
            repoId={repoId}
            items={items}
            selectedKey={selectedRowKey}
            loading={solutionsQuery.isLoading}
            onSelect={(sol: SolutionSummaryDTO) => setInspectedKey(sol.key)}
            onOpenDesigner={(sol: SolutionSummaryDTO) => openDesigner(sol.key)}
          />
        ) : (
          <SolutionTable
            items={items}
            selectedKey={selectedRowKey}
            activeCategory={filters.category}
            loading={solutionsQuery.isLoading}
            onSelect={(sol: SolutionSummaryDTO) => setInspectedKey(sol.key)}
            onOpenDesigner={(sol: SolutionSummaryDTO) => openDesigner(sol.key)}
            onToggleCategory={(category) => updateFilters({ category })}
          />
        )}
      </section>

      <SolutionDrawer
        solutionKey={inspectedKey}
        onClose={() => setInspectedKey(null)}
        onOpenDesigner={openDesigner}
      />

      <NewSolutionModal
        open={newModalOpen}
        repoId={repoId}
        facets={facetsQuery.data}
        onClose={() => setNewModalOpen(false)}
        onCreated={(detail) => {
          setNewModalOpen(false)
          void qc.invalidateQueries({ queryKey: queryKeys.solutionsForRepo(repoId) })
          void qc.invalidateQueries({ queryKey: queryKeys.repoFacets(repoId) })
          pushToast({
            tone: 'success',
            title: `Created ${detail.key.package}/${detail.key.id}`,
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
