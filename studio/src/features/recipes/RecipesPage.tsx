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
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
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
        title: passed ? t('recipes.conformancePassed') : t('recipes.conformanceFailed'),
        description:
          findingCount === 0
            ? isZh
              ? '所有步骤引用与依赖绑定均已通过检验。'
              : 'All steps, refs, and bindings verified cleanly.'
            : isZh
              ? `共发现 ${findingCount} 项一致性提示。`
              : `${findingCount} conformance finding(s) reported.`,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setCheckErrorByKey((prev) => ({ ...prev, [recipeKey]: message }))
      pushToast({ tone: 'error', title: message })
    } finally {
      setCheckingKey((cur) => (cur === recipeKey ? null : cur))
    }
  }

  if (!repoId) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-xs text-[var(--text-secondary)]">
        {t('library.noRepo')}
      </div>
    )
  }

  return (
    <div className="h-full overflow-hidden bg-[var(--bg-canvas)] pt-20">
      <div className="mx-auto flex h-full max-w-[1600px] gap-6 px-6 pb-6 sm:px-8">
        {/* Left Recipe List Card */}
        <aside className="weft-card flex w-72 shrink-0 flex-col overflow-hidden rounded-3xl">
          <div className="p-4 pb-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                <Workflow className="h-4 w-4 text-[var(--text-muted)]" />
                <span>{t('recipes.title')}</span>
              </div>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {t('recipes.total', { count: allRecipes.length })}
              </span>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder={t('recipes.filterPlaceholder')}
                aria-label={t('recipes.filterPlaceholder')}
                className="weft-well h-9 w-full rounded-full pl-9 pr-7 text-xs placeholder:text-[var(--text-muted)]"
              />
              {filterText && (
                <button
                  type="button"
                  aria-label={t('library.clearSearch')}
                  onClick={() => setFilterText('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            {listQuery.isLoading ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                {t('recipes.loading')}
              </div>
            ) : listQuery.isError ? (
              <div className="rounded-2xl bg-[var(--danger-bg)] p-3 text-[11px] text-[var(--danger)]">
                {isZh ? `无法加载仓库 ${repoId} 的流程管线。` : `Unable to load recipes for ${repoId}.`}
              </div>
            ) : filteredRecipes.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                {allRecipes.length === 0 ? t('recipes.emptyRepo') : t('recipes.emptyFilter')}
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
                      className={`flex w-full flex-col gap-1 rounded-2xl px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {item.title || item.id}
                        </span>
                        {item.has_cycle && (
                          <Badge tone="danger">
                            <AlertCircle className="h-2.5 w-2.5" />
                            {isZh ? '环' : 'Cycle'}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[10px] text-[var(--text-muted)]">
                        <span className="truncate">{item.id}</span>
                        <span>·</span>
                        <span>
                          {item.step_count} {isZh ? '步' : 'steps'}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Main Pipeline Canvas */}
        <section className="weft-card min-w-0 flex-1 overflow-hidden rounded-3xl">
          {!activeRecipeId ? (
            <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--text-muted)]">
              {t('recipes.selectPrompt')}
            </div>
          ) : detailQuery.isLoading ? (
            <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
              {t('recipes.loading')}
            </div>
          ) : detailQuery.isError || !detailQuery.data ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-xs text-[var(--danger)]">
              <AlertCircle className="h-5 w-5" />
              <span>
                {isZh ? `无法加载管线「${activeRecipeId}」。` : `Unable to load recipe “${activeRecipeId}”.`}
              </span>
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
    </div>
  )
}
