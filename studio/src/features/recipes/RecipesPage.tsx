import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { AlertCircle, Search, Workflow, X } from 'lucide-react'
import { checkRecipe, getRecipe, listRecipes } from '../../api/endpoints/recipes'
import type { RecipeConformanceDTO, RepoDTO } from '../../api/types.gen'
import { buildRecipesUrl } from '../../app/router'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { RecipePipeline } from './RecipePipeline'

interface ShellContext {
  activeRepoId?: string
  repos: RepoDTO[]
}

export function RecipesPage() {
  const { t } = useI18n()
  const { activeRepoId } = useOutletContext<ShellContext>()
  const params = useParams<{ repo?: string; id?: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const pushToast = useUIStore((s) => s.pushToast)

  const repoId = params.repo || searchParams.get('repo') || activeRepoId || ''
  const [filterText, setFilterText] = useState('')
  const [conformanceByKey, setConformanceByKey] = useState<Record<string, RecipeConformanceDTO>>({})
  const [checkErrorByKey, setCheckErrorByKey] = useState<Record<string, string | null>>({})
  const [checkingKey, setCheckingKey] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: queryKeys.recipes(repoId),
    queryFn: ({ signal }) => listRecipes(repoId, signal),
    enabled: Boolean(repoId),
  })

  const allRecipes = useMemo(() => listQuery.data?.items ?? [], [listQuery.data?.items])

  const filteredRecipes = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return allRecipes
    return allRecipes.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        (r.title?.toLowerCase().includes(q) ?? false) ||
        (r.summary?.toLowerCase().includes(q) ?? false) ||
        r.rel_path.toLowerCase().includes(q),
    )
  }, [allRecipes, filterText])

  const activeRecipeId = useMemo(() => {
    if (params.id) return params.id
    return allRecipes[0]?.id ?? ''
  }, [allRecipes, params.id])

  const recipeKey = repoId && activeRecipeId ? `${repoId}/${activeRecipeId}` : ''

  const detailQuery = useQuery({
    queryKey: queryKeys.recipe(repoId, activeRecipeId),
    queryFn: ({ signal }) => getRecipe(repoId, activeRecipeId, signal),
    enabled: Boolean(repoId && activeRecipeId),
  })

  const handleSelectRecipe = (nextId: string) => {
    navigate(buildRecipesUrl({ repo: repoId, id: nextId }))
  }

  const handleCheckConformance = async () => {
    if (!repoId || !activeRecipeId || !recipeKey) return
    setCheckingKey(recipeKey)
    setCheckErrorByKey((prev) => ({ ...prev, [recipeKey]: null }))
    try {
      const result = await checkRecipe(repoId, activeRecipeId)
      setConformanceByKey((prev) => ({ ...prev, [recipeKey]: result.conformance }))
      const passed = result.conformance.conformant && result.conformance.valid
      const findingCount = result.conformance.findings?.length ?? 0
      pushToast({
        tone: passed ? 'success' : 'warning',
        title: passed ? `Recipe "${activeRecipeId}" conformant` : `Conformance findings on "${activeRecipeId}"`,
        description:
          findingCount === 0
            ? 'All steps, refs, and bindings verified cleanly.'
            : `${findingCount} finding${findingCount === 1 ? '' : 's'} reported by Registry conformance.`,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setCheckErrorByKey((prev) => ({ ...prev, [recipeKey]: message }))
      pushToast({
        tone: 'error',
        title: 'Recipe conformance check failed',
        description: message,
      })
    } finally {
      setCheckingKey((cur) => (cur === recipeKey ? null : cur))
    }
  }

  if (!repoId) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--text-secondary)]">
        No template repository registered yet. Open Repositories to add one.
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 bg-[var(--bg-canvas)]">
      {/* Left Recipe List Rail */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-panel)]">
        <div className="border-b border-[var(--border-hairline)] p-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Workflow className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>{t('recipes.title')}</span>
            </div>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              {t('recipes.total', { count: allRecipes.length })}
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={t('recipes.filterPlaceholder')}
              aria-label="Filter recipes"
              className="h-7 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] pl-8 pr-6 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {filterText && (
              <button
                type="button"
                aria-label="Clear recipe filter"
                onClick={() => setFilterText('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {listQuery.isLoading ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              Loading recipes…
            </div>
          ) : listQuery.isError ? (
            <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-[11px] text-[var(--danger)]">
              Unable to load recipes for {repoId}.
            </div>
          ) : filteredRecipes.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              {allRecipes.length === 0
                ? 'No recipes/*.json found in this repository.'
                : 'No recipes match that filter.'}
            </div>
          ) : (
            <div className="space-y-1">
              {filteredRecipes.map((item) => {
                const selected = item.id === activeRecipeId
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectRecipe(item.id)}
                    className={`flex w-full flex-col gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[var(--border-strong)] bg-[var(--bg-active)] text-[var(--text-primary)]'
                        : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate font-mono text-xs font-medium text-[var(--text-primary)]">
                        {item.id}
                      </span>
                      {item.has_cycle && (
                        <Badge tone="danger" title="Cycle detected">
                          <AlertCircle className="h-2.5 w-2.5" />
                          Cycle
                        </Badge>
                      )}
                    </div>
                    {item.title && (
                      <div className="truncate text-[11px] text-[var(--text-secondary)]">
                        {item.title}
                      </div>
                    )}
                    <div className="flex items-center gap-2 font-mono text-[10px] text-[var(--text-muted)]">
                      <span>{item.step_count} steps</span>
                      <span>·</span>
                      <span>{item.edge_count} edges</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main Pipeline View */}
      <section className="min-w-0 flex-1 overflow-hidden">
        {!activeRecipeId ? (
          <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--text-muted)]">
            Select a recipe to inspect its read-only topological pipeline.
          </div>
        ) : detailQuery.isLoading ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            Loading recipe pipeline…
          </div>
        ) : detailQuery.isError || !detailQuery.data ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-xs text-[var(--danger)]">
            <AlertCircle className="h-5 w-5" />
            <span>Unable to load recipe “{activeRecipeId}”.</span>
          </div>
        ) : (
          <RecipePipeline
            repoId={repoId}
            recipe={detailQuery.data}
            conformance={conformanceByKey[recipeKey] ?? null}
            checking={checkingKey === recipeKey}
            checkError={checkErrorByKey[recipeKey] ?? null}
            onCheckConformance={() => void handleCheckConformance()}
          />
        )}
      </section>
    </div>
  )
}
