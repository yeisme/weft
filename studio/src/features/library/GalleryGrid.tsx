import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Clapperboard, Eye, GitFork, Info, Layers, Plus, Sparkles } from 'lucide-react'
import { getEvidenceSummary } from '../../api/endpoints/evidence'
import { listLinks, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type {
  EvidenceSummaryItemDTO,
  SolutionSummaryDTO,
  TemplateAssetLinkDTO,
  TemplateDemoDTO,
} from '../../api/types.gen'
import {
  CreativeIconBadge,
  getCategoryIconSpec,
} from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { DemoMediaPreview } from '../templates/DemoMediaPreview'
import {
  getCategoryLabel,
  isLinkDrifted,
  matchEvidenceSummary,
  matchSolutionLinks,
} from './galleryHelpers'

export { getCategoryLabel, isLinkDrifted, matchEvidenceSummary, matchSolutionLinks }

interface GalleryGridProps {
  repoId: string
  items: SolutionSummaryDTO[]
  demos?: TemplateDemoDTO[]
  selectedKey?: string
  loading?: boolean
  writeDisabled?: boolean
  onSelect: (sol: SolutionSummaryDTO) => void
  onPreviewDemo?: (sol: SolutionSummaryDTO) => void
  onRemixDemo?: (sol: SolutionSummaryDTO, demo: TemplateDemoDTO) => void
  onAddDemo?: (sol: SolutionSummaryDTO) => void
  onOpenDesigner: (sol: SolutionSummaryDTO) => void
  onFork?: (sol: SolutionSummaryDTO) => void
  onAddToDrama?: (sol: SolutionSummaryDTO) => void
}

export function GalleryGrid({
  repoId,
  items,
  demos = [],
  selectedKey,
  loading = false,
  writeDisabled = false,
  onSelect,
  onPreviewDemo,
  onRemixDemo,
  onAddDemo,
  onOpenDesigner,
  onFork,
  onAddToDrama,
}: GalleryGridProps) {
  const { locale, t } = useI18n()

  const linksQuery = useQuery({
    queryKey: queryKeys.vaultLinks({ repo_id: repoId }),
    queryFn: ({ signal }) => listLinks({ repo_id: repoId }, signal),
    enabled: Boolean(repoId),
  })

  const evidenceSummaryQuery = useQuery({
    queryKey: queryKeys.vaultEvidenceSummary(repoId),
    queryFn: ({ signal }) => getEvidenceSummary(repoId, signal),
    enabled: Boolean(repoId),
    staleTime: 30_000,
  })

  const linksBySolution = useMemo(() => {
    const allLinks = linksQuery.data?.items ?? []
    const map = new Map<string, TemplateAssetLinkDTO[]>()
    for (const sol of items) {
      const k = `${sol.key.repo}/${sol.key.package}/${sol.key.id}`
      map.set(k, matchSolutionLinks(sol, allLinks))
    }
    return map
  }, [items, linksQuery.data?.items])

  const evidenceBySolution = useMemo(() => {
    const summaries = evidenceSummaryQuery.data?.items ?? []
    const map = new Map<string, EvidenceSummaryItemDTO>()
    for (const sol of items) {
      const k = `${sol.key.repo}/${sol.key.package}/${sol.key.id}`
      const matched = matchEvidenceSummary(sol, summaries)
      if (matched) map.set(k, matched)
    }
    return map
  }, [evidenceSummaryQuery.data?.items, items])

  const demoBySolution = useMemo(() => {
    const map = new Map<string, TemplateDemoDTO>()
    for (const demo of demos) {
      if (!demo.package || !demo.solution_id) continue
      const k = `${demo.repo_id}/${demo.package}/${demo.solution_id}`
      const prev = map.get(k)
      if (!prev || (demo.is_featured && !prev.is_featured)) {
        map.set(k, demo)
      }
    }
    return map
  }, [demos])

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-20 text-xs text-[var(--text-muted)]">
        {t('library.loadingGallery')}
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center py-20 text-xs text-[var(--text-muted)]">
        {t('library.noMatches')}
      </div>
    )
  }

  return (
    <div
      data-testid="library-gallery-grid"
      className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
    >
      {items.map((sol) => {
        const rowKey = `${sol.key.repo}/${sol.key.package}/${sol.key.id}`
        const active = rowKey === selectedKey
        const matchedLinks = linksBySolution.get(rowKey) ?? []
        const primaryLink = matchedLinks[0]
        const evSummary = evidenceBySolution.get(rowKey)
        const primaryDemo = demoBySolution.get(rowKey)
        const drifted = primaryLink ? isLinkDrifted(primaryLink, sol.digest) : false

        // Real visual cover ONLY from Demo, Vault template_asset_link, OR real evidence summary output asset (ZERO fake covers!)
        const coverAssetId = !primaryDemo
          ? primaryLink?.asset_id || evSummary?.latest_output_asset_id || null
          : null

        const enTitle = sol.locales?.en?.title
        const zhTitle = sol.locales?.['zh-CN']?.title
        const title =
          locale === 'zh-CN'
            ? zhTitle || enTitle || sol.key.id
            : enTitle || zhTitle || sol.key.id
        const summary =
          locale === 'zh-CN'
            ? sol.locales?.['zh-CN']?.summary || sol.locales?.en?.summary || ''
            : sol.locales?.en?.summary || sol.locales?.['zh-CN']?.summary || ''

        const categoryLabel = getCategoryLabel(sol.category, t)
        const catIcon = getCategoryIconSpec(sol.category)

        return (
          <article
            key={rowKey}
            data-testid={`gallery-card-${sol.key.id}`}
            onClick={() => onOpenDesigner(sol)}
            className={`group weft-card flex flex-col overflow-hidden rounded-2xl transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--bg-elevated)]/85 cursor-pointer ${
              active ? 'ring-2 ring-[var(--accent)]/60' : ''
            }`}
          >
            {primaryDemo ? (
              <DemoMediaPreview demo={primaryDemo} mode="card" />
            ) : coverAssetId ? (
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--bg-canvas)]">
                <img
                  src={resolveAssetMediaUrl(coverAssetId, 'preview1024')}
                  alt={title}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090a0c]/75 via-transparent to-transparent" />
                {drifted && (
                  <div className="absolute left-3 top-3">
                    <Badge tone="amber" className="backdrop-blur-md">
                      <AlertTriangle className="h-3 w-3" />
                      {t('library.drifted')}
                    </Badge>
                  </div>
                )}
                {evSummary && evSummary.total_count > 0 && (
                  <span className="weft-glass absolute bottom-2.5 left-3 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-medium text-[#eceae6]">
                    <Sparkles className="h-2.5 w-2.5 text-[var(--amber)]" />
                    {t('library.evidenceCount', { count: evSummary.total_count })}
                  </span>
                )}
              </div>
            ) : null}

            <div className="flex flex-1 flex-col justify-between gap-4 p-5">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <CreativeIconBadge
                      icon={catIcon.icon}
                      accent={catIcon.accent}
                      size="sm"
                      className="mt-0.5"
                    />
                    <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug tracking-tight text-[var(--text-primary)]">
                      {title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label={`${t('library.inspect')} ${title}`}
                    title={t('library.inspect')}
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelect(sol)
                    }}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] opacity-0 transition-all hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100 cursor-pointer"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </button>
                </div>

                {summary && (
                  <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {summary}
                  </p>
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                {(onAddToDrama || onFork || onPreviewDemo || onAddDemo) && (
                  <div className="flex flex-wrap items-center gap-1.5 opacity-90 transition-opacity group-hover:opacity-100">
                    {primaryDemo && onPreviewDemo && (
                      <button
                        type="button"
                        data-testid={`gallery-preview-demo-${sol.key.id}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onPreviewDemo(sol)
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--amber-bg)] px-2.5 py-1 text-[10px] font-medium text-[var(--amber)] transition-colors hover:brightness-110 cursor-pointer"
                      >
                        <Eye className="h-3 w-3" />
                        <span>{t('demos.previewDemo')}</span>
                      </button>
                    )}
                    {primaryDemo && onRemixDemo && !writeDisabled ? (
                      <button
                        type="button"
                        data-testid={`gallery-remix-demo-${sol.key.id}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onRemixDemo(sol, primaryDemo)
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] cursor-pointer"
                      >
                        <Clapperboard className="h-3 w-3" />
                        <span>{t('demos.remixIntoDrama')}</span>
                      </button>
                    ) : onAddToDrama && !writeDisabled ? (
                      <button
                        type="button"
                        data-testid={`gallery-add-drama-${sol.key.id}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onAddToDrama(sol)
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] cursor-pointer"
                      >
                        <Clapperboard className="h-3 w-3" />
                        <span>{t('templates.addToDrama')}</span>
                      </button>
                    ) : null}
                    {onAddDemo && !writeDisabled && (
                      <button
                        type="button"
                        data-testid={`gallery-add-demo-${sol.key.id}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onAddDemo(sol)
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>{t('demos.addDemo')}</span>
                      </button>
                    )}
                    {onFork && !writeDisabled && (
                      <button
                        type="button"
                        data-testid={`gallery-fork-${sol.key.id}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onFork(sol)
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <GitFork className="h-3 w-3" />
                        <span>{t('templates.forkLocal')}</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <div className="flex min-w-0 items-center gap-2 truncate">
                    <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                      <Layers className="h-3 w-3 opacity-70" />
                      {sol.role_count}{' '}
                      {sol.role_count === 1 ? t('library.roleSingular') : t('library.rolePlural')}
                    </span>
                    <span>·</span>
                    <span className="truncate">{categoryLabel}</span>
                  </div>

                  <span className="shrink-0 font-mono text-[10px] opacity-60">v{sol.version}</span>
                </div>
              </div>
            </div>
          </article>
        )
      })}
    </div>
  )
}
