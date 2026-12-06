import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, FilterX } from 'lucide-react'
import type { FacetBucketDTO, RepoFacetsDTO } from '../../api/types.gen'
import type { LibraryUrlParams } from '../../app/router'
import { useI18n } from '../../i18n'

interface FacetBarProps {
  facets?: RepoFacetsDTO
  loading?: boolean
  filters: LibraryUrlParams
  onChangeFilter: (patch: Partial<LibraryUrlParams>) => void
  onResetFilters: () => void
}

interface SectionProps {
  title: string
  buckets: FacetBucketDTO[]
  activeValue?: string
  stripPrefix?: string
  defaultOpen?: boolean
  onSelect: (value: string | undefined) => void
}

function FacetSection({
  title,
  buckets,
  activeValue,
  stripPrefix,
  defaultOpen = true,
  onSelect,
}: SectionProps) {
  const [open, setOpen] = useState(defaultOpen)
  const [expanded, setExpanded] = useState(false)

  if (buckets.length === 0) return null

  const visible = expanded ? buckets : buckets.slice(0, 10)
  const hiddenCount = Math.max(0, buckets.length - visible.length)

  return (
    <div className="border-b border-[var(--border-hairline)] py-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        <span>{title}</span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>

      {open && (
        <div className="mt-1.5 flex flex-col gap-0.5">
          {visible.map((bucket) => {
            const rawVal = stripPrefix
              ? bucket.value.replace(stripPrefix, '')
              : bucket.value
            const isActive = activeValue === rawVal || activeValue === bucket.value
            return (
              <button
                key={bucket.value}
                type="button"
                onClick={() => onSelect(isActive ? undefined : rawVal)}
                className={`flex items-center justify-between rounded px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="truncate font-mono text-[11px]">{rawVal}</span>
                <span className="ml-2 shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  {bucket.count}
                </span>
              </button>
            )
          })}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="mt-1 px-2 text-left text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Show {hiddenCount} more…
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function FacetBar({
  facets,
  loading,
  filters,
  onChangeFilter,
  onResetFilters,
}: FacetBarProps) {
  const { t } = useI18n()
  const { modalities, consumers, generalTags } = useMemo(() => {
    const tags = facets?.tags ?? []
    const mod: FacetBucketDTO[] = []
    const cons: FacetBucketDTO[] = []
    const other: FacetBucketDTO[] = []
    for (const bucket of tags) {
      if (bucket.value.startsWith('modality:')) {
        mod.push(bucket)
      } else if (bucket.value.startsWith('consumer:')) {
        cons.push(bucket)
      } else {
        other.push(bucket)
      }
    }
    return { modalities: mod, consumers: cons, generalTags: other }
  }, [facets?.tags])

  const hasActiveFilter = Boolean(
    filters.category ||
      filters.maturity ||
      filters.modality ||
      filters.consumer ||
      filters.tag ||
      filters.q,
  )

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-panel)]">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3.5 py-2.5">
        <span className="text-xs font-semibold text-[var(--text-primary)]">{t('library.facets')}</span>
        {hasActiveFilter && (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <FilterX className="h-3 w-3" />
            {t('library.reset')}
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 pb-4">
        {loading ? (
          <div className="space-y-2 py-4 text-xs text-[var(--text-muted)]">
            {t('library.loadingFacets')}
          </div>
        ) : !facets ? (
          <div className="py-4 text-xs text-[var(--text-muted)]">{t('library.noFacetData')}</div>
        ) : (
          <>
            <FacetSection
              title={t('library.facetCategory')}
              buckets={facets.categories ?? []}
              activeValue={filters.category}
              onSelect={(v) => onChangeFilter({ category: v })}
            />
            <FacetSection
              title={t('library.facetMaturity')}
              buckets={facets.maturities ?? []}
              activeValue={filters.maturity}
              onSelect={(v) => onChangeFilter({ maturity: v })}
            />
            <FacetSection
              title={t('library.facetModality')}
              buckets={modalities}
              stripPrefix="modality:"
              activeValue={filters.modality}
              onSelect={(v) => onChangeFilter({ modality: v })}
            />
            <FacetSection
              title={t('library.facetConsumer')}
              buckets={consumers}
              stripPrefix="consumer:"
              activeValue={filters.consumer}
              onSelect={(v) => onChangeFilter({ consumer: v })}
            />
            <FacetSection
              title={t('library.facetTags')}
              buckets={generalTags}
              activeValue={filters.tag}
              defaultOpen={false}
              onSelect={(v) => onChangeFilter({ tag: v })}
            />
          </>
        )}
      </div>
    </aside>
  )
}
