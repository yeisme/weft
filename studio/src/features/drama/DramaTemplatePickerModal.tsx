import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Search, Sparkles, X } from 'lucide-react'
import { formatPromptRepoRef, listSolutions } from '../../api/endpoints/solutions'
import type { DramaStage, SolutionSummaryDTO } from '../../api/types.gen'
import {
  CreativeIconBadge,
  getCategoryIconSpec,
} from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { getStageSpec } from './dramaConstants'

interface DramaTemplatePickerModalProps {
  open: boolean
  repoId?: string
  stage: DramaStage
  onClose: () => void
  onPickTemplate: (payload: {
    title: string
    icon: string
    solution_ref: string
    role: string
    locale: string
  }) => void
}

function scoreSolutionForStage(sol: SolutionSummaryDTO, stage: DramaStage): number {
  const spec = getStageSpec(stage)
  const idLower = sol.key.id.toLowerCase()
  if (spec.recommendedIds.some((rid) => idLower.includes(rid))) return 100
  let score = 0
  if (idLower.includes('drama')) score += 40
  const haystack = [
    idLower,
    sol.category,
    ...(sol.tags ?? []),
    sol.locales?.en?.title ?? '',
    sol.locales?.['zh-CN']?.title ?? '',
  ]
    .join(' ')
    .toLowerCase()
  for (const kw of spec.keywords) {
    if (haystack.includes(kw)) score += 15
  }
  return score
}

export function DramaTemplatePickerModal({
  open,
  repoId,
  stage,
  onClose,
  onPickTemplate,
}: DramaTemplatePickerModalProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const stageSpec = getStageSpec(stage)
  const [search, setSearch] = useState('')

  const solutionsQuery = useQuery({
    queryKey: queryKeys.solutions(repoId ?? '', { q: search.trim() || undefined }),
    queryFn: ({ signal }) =>
      listSolutions(repoId!, { q: search.trim() || undefined }, signal),
    enabled: open && Boolean(repoId),
  })

  const ranked = useMemo(() => {
    const items = solutionsQuery.data?.items ?? []
    return items
      .map((sol) => ({ sol, score: scoreSolutionForStage(sol, stage) }))
      .sort((a, b) => b.score - a.score)
  }, [solutionsQuery.data?.items, stage])

  return (
    <Modal
      open={open}
      onClose={onClose}
      widthClass="max-w-2xl"
      title={t('drama.templatePickerTitle')}
      subtitle={
        isZh
          ? `为「${stageSpec.titleZh}」挑选官方做剧模板或任意本地提示词配方`
          : `Pick a curated drama template or local recipe for ${stageSpec.titleEn}`
      }
    >
      <div data-testid="drama-template-picker" className="space-y-4 text-xs">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('drama.templatePickerSearch')}
            className="weft-well h-10 w-full rounded-full pl-9 pr-8 text-xs placeholder:text-[var(--text-muted)]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label={t('library.clearSearch')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="max-h-[54vh] space-y-2 overflow-y-auto pr-1">
          {!repoId ? (
            <div className="py-10 text-center text-[var(--text-muted)]">
              {t('library.noRepo')}
            </div>
          ) : solutionsQuery.isLoading ? (
            <div className="py-10 text-center text-[var(--text-muted)]">
              {t('library.loadingSolutions')}
            </div>
          ) : ranked.length === 0 ? (
            <div className="py-10 text-center text-[var(--text-muted)]">
              {t('library.noMatches')}
            </div>
          ) : (
            ranked.map(({ sol, score }) => {
              const title = isZh
                ? sol.locales?.['zh-CN']?.title || sol.locales?.en?.title || sol.key.id
                : sol.locales?.en?.title || sol.locales?.['zh-CN']?.title || sol.key.id
              const summary = isZh
                ? sol.locales?.['zh-CN']?.summary || sol.locales?.en?.summary || ''
                : sol.locales?.en?.summary || sol.locales?.['zh-CN']?.summary || ''
              const iconSpec = getCategoryIconSpec(sol.category)
              const recommended = score >= 30

              return (
                <div
                  key={`${sol.key.repo}/${sol.key.package}/${sol.key.id}`}
                  className="flex items-start justify-between gap-3 rounded-2xl bg-[var(--bg-well)] p-3.5 transition-colors hover:bg-[var(--bg-hover)]/75"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <CreativeIconBadge icon={iconSpec.icon} accent={iconSpec.accent} size="sm" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-semibold text-[var(--text-primary)]">
                          {title}
                        </span>
                        {recommended && (
                          <Badge tone="amber">
                            <Sparkles className="h-2.5 w-2.5" />
                            {isZh ? '本阶段推荐' : 'Recommended'}
                          </Badge>
                        )}
                      </div>
                      {summary && (
                        <p className="line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                          {summary}
                        </p>
                      )}
                      <div className="font-mono text-[10px] text-[var(--text-muted)]">
                        {sol.key.package}/{sol.key.id} · v{sol.version}
                      </div>
                    </div>
                  </div>

                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      onPickTemplate({
                        title,
                        icon: stageSpec.icon,
                        solution_ref: formatPromptRepoRef({
                          repo: sol.key.repo,
                          pkg: sol.key.package,
                          id: sol.key.id,
                          version: sol.version,
                        }),
                        role: 'main',
                        locale: 'en',
                      })
                      onClose()
                    }}
                  >
                    <Plus className="h-3 w-3" />
                    <span>{isZh ? '加入阶段' : 'Add'}</span>
                  </Button>
                </div>
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}
