import { LayoutGrid, Loader2, Plus, Search, Sparkles, Table2, X } from 'lucide-react'
import type { RepoFacetsDTO, SolutionSummaryDTO, TemplateDemoDTO } from '../../api/types.gen'
import type { LibraryUrlParams, TemplateSourceFilter } from '../../app/router'
import {
  CreativeIcon,
  CreativeIconBadge,
  getCategoryIconSpec,
} from '../../components/icons/CreativeIcon'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { GalleryGrid, getCategoryLabel } from '../library/GalleryGrid'
import { LibraryFilterPopover } from '../library/LibraryFilterPopover'
import { SolutionTable } from '../library/SolutionTable'

interface LocalTemplatesViewProps {
  repoId: string
  facets?: RepoFacetsDTO
  filters: LibraryUrlParams
  sourceFilter: TemplateSourceFilter
  categoryPills: Array<{ value: string; count?: number }>
  totalAll: number
  items: SolutionSummaryDTO[]
  demos: TemplateDemoDTO[]
  demosLoading?: boolean
  seedingDemos?: boolean
  selectedRowKey?: string
  loading: boolean
  writeDisabled: boolean
  onUpdateFilters: (patch: Partial<LibraryUrlParams>) => void
  onRunRepoJob: (kind: 'validate' | 'build') => void
  onSeedOfficialDemos?: () => void
  onOpenNewTemplate: () => void
  onSelect: (sol: SolutionSummaryDTO) => void
  onPreviewDemo: (sol: SolutionSummaryDTO) => void
  onRemixDemo: (sol: SolutionSummaryDTO, demo: TemplateDemoDTO) => void
  onAddDemo: (sol: SolutionSummaryDTO) => void
  onOpenDesigner: (sol: SolutionSummaryDTO) => void
  onFork: (sol: SolutionSummaryDTO) => void
  onAddToDrama: (sol: SolutionSummaryDTO) => void
}

export function LocalTemplatesView({
  repoId,
  facets,
  filters,
  sourceFilter,
  categoryPills,
  totalAll,
  items,
  demos,
  demosLoading = false,
  seedingDemos = false,
  selectedRowKey,
  loading,
  writeDisabled,
  onUpdateFilters,
  onRunRepoJob,
  onSeedOfficialDemos,
  onOpenNewTemplate,
  onSelect,
  onPreviewDemo,
  onRemixDemo,
  onAddDemo,
  onOpenDesigner,
  onFork,
  onAddToDrama,
}: LocalTemplatesViewProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <div className="relative w-full max-w-xs sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={filters.q ?? ''}
                onChange={(e) => onUpdateFilters({ q: e.target.value || undefined })}
                placeholder={t('library.searchPlaceholder')}
                className="weft-well h-9 w-full rounded-full pl-9 pr-8 text-xs placeholder:text-[var(--text-muted)]"
              />
              {filters.q && (
                <button
                  type="button"
                  onClick={() => onUpdateFilters({ q: undefined })}
                  aria-label={t('library.clearSearch')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex rounded-full bg-[var(--bg-panel)] p-0.5 text-[11px]">
              {(
                [
                  ['all', isZh ? '全部' : 'All'],
                  ['local', isZh ? '本地库' : 'Local'],
                  ['remote', isZh ? '远程同步' : 'Synced'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onUpdateFilters({ source: val })}
                  className={`rounded-full px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    sourceFilter === val
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {!demosLoading && demos.length === 0 && onSeedOfficialDemos && !writeDisabled && (
              <Button
                variant="secondary"
                size="sm"
                data-testid="hub-seed-demos-btn"
                disabled={seedingDemos}
                onClick={onSeedOfficialDemos}
              >
                {seedingDemos ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[var(--amber)]" />
                )}
                <span>{seedingDemos ? t('demos.seedingOfficial') : t('demos.seedOfficial')}</span>
              </Button>
            )}
            <LibraryFilterPopover
              facets={facets}
              filters={filters}
              writeDisabled={writeDisabled}
              onUpdateFilters={onUpdateFilters}
              onResetFilters={() =>
                onUpdateFilters({
                  q: undefined,
                  category: undefined,
                  tag: undefined,
                  maturity: undefined,
                  consumer: undefined,
                  modality: undefined,
                })
              }
              onRunRepoJob={onRunRepoJob}
            />

            <div className="inline-flex rounded-full bg-[var(--bg-panel)] p-0.5 text-xs">
              <button
                type="button"
                aria-pressed={filters.view !== 'table'}
                onClick={() => onUpdateFilters({ view: 'gallery' })}
                className={`rounded-full p-1.5 cursor-pointer ${
                  filters.view !== 'table'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={filters.view === 'table'}
                onClick={() => onUpdateFilters({ view: 'table' })}
                className={`rounded-full p-1.5 cursor-pointer ${
                  filters.view === 'table'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <Button
              variant="primary"
              size="sm"
              disabled={writeDisabled}
              data-testid="hub-new-template-btn"
              onClick={onOpenNewTemplate}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('capsuleNav.newTemplate')}</span>
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onUpdateFilters({ category: undefined })}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
              !filters.category
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {t('library.allCount', { count: totalAll })}
          </button>
          {categoryPills.map((cat) => {
            const active = filters.category === cat.value
            const iconSpec = getCategoryIconSpec(cat.value)
            return (
              <button
                key={cat.value}
                type="button"
                onClick={() => onUpdateFilters({ category: active ? undefined : cat.value })}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full py-1 pl-2 pr-3 text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {active ? (
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-fg)]/12 text-[var(--accent-fg)]">
                    <CreativeIcon name={iconSpec.icon} className="h-3.5 w-3.5" />
                  </span>
                ) : (
                  <CreativeIconBadge icon={iconSpec.icon} accent={iconSpec.accent} size="xs" />
                )}
                <span>{getCategoryLabel(cat.value, t)}</span>
                {cat.count !== undefined && (
                  <span className="tabular-nums opacity-65">{cat.count}</span>
                )}
              </button>
            )
          })}
        </div>
      </section>

      {filters.view === 'table' ? (
        <SolutionTable
          items={items}
          selectedKey={selectedRowKey}
          loading={loading}
          onSelect={onSelect}
          onOpenDesigner={onOpenDesigner}
        />
      ) : (
        <GalleryGrid
          repoId={repoId}
          items={items}
          demos={demos}
          selectedKey={selectedRowKey}
          loading={loading}
          writeDisabled={writeDisabled}
          onSelect={onSelect}
          onPreviewDemo={onPreviewDemo}
          onRemixDemo={onRemixDemo}
          onAddDemo={onAddDemo}
          onOpenDesigner={onOpenDesigner}
          onFork={onFork}
          onAddToDrama={onAddToDrama}
        />
      )}
    </div>
  )
}
