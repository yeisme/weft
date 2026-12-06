import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, Hammer, SlidersHorizontal } from 'lucide-react'
import type { RepoFacetsDTO } from '../../api/types.gen'
import type { LibraryUrlParams } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'

interface LibraryFilterPopoverProps {
  facets?: RepoFacetsDTO
  filters: LibraryUrlParams
  writeDisabled: boolean
  onUpdateFilters: (patch: Partial<LibraryUrlParams>) => void
  onResetFilters: () => void
  onRunRepoJob: (kind: 'validate' | 'build') => void | Promise<void>
}

export function LibraryFilterPopover({
  facets,
  filters,
  writeDisabled,
  onUpdateFilters,
  onResetFilters,
  onRunRepoJob,
}: LibraryFilterPopoverProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const modalityBuckets = useMemo(
    () =>
      (facets?.tags ?? [])
        .filter((b) => b.value.startsWith('modality:'))
        .map((b) => ({ value: b.value.slice('modality:'.length), count: b.count })),
    [facets?.tags],
  )
  const consumerBuckets = useMemo(
    () =>
      (facets?.tags ?? [])
        .filter((b) => b.value.startsWith('consumer:'))
        .map((b) => ({ value: b.value.slice('consumer:'.length), count: b.count })),
    [facets?.tags],
  )
  const otherTags = useMemo(
    () =>
      (facets?.tags ?? [])
        .filter(
          (b) =>
            !b.value.startsWith('category:') &&
            !b.value.startsWith('modality:') &&
            !b.value.startsWith('consumer:'),
        )
        .slice(0, 12),
    [facets?.tags],
  )

  const activeExtraCount = [
    filters.maturity,
    filters.modality,
    filters.consumer,
    filters.tag,
  ].filter(Boolean).length

  const chipClass = (active: boolean) =>
    `rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer ${
      active
        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
        : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
    }`

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-testid="library-filter-trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors cursor-pointer ${
          open || activeExtraCount > 0
            ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
            : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span>{t('library.facets')}</span>
        {activeExtraCount > 0 && (
          <span className="rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-semibold text-[var(--accent-fg)]">
            {activeExtraCount}
          </span>
        )}
        <ChevronDown className="h-3 w-3 opacity-70" />
      </button>

      {open && (
        <div
          role="dialog"
          className="weft-glass weft-float absolute right-0 top-full z-40 mt-2 w-80 space-y-4 rounded-3xl p-5 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text-primary)]">{t('library.facets')}</span>
            {activeExtraCount > 0 && (
              <button
                type="button"
                onClick={onResetFilters}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {t('library.reset')}
              </button>
            )}
          </div>

          {facets?.maturities && facets.maturities.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--text-muted)]">
                {t('library.facetMaturity')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {facets.maturities.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    onClick={() =>
                      onUpdateFilters({
                        maturity: filters.maturity === b.value ? undefined : b.value,
                      })
                    }
                    className={chipClass(filters.maturity === b.value)}
                  >
                    {b.value} ({b.count})
                  </button>
                ))}
              </div>
            </div>
          )}

          {modalityBuckets.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--text-muted)]">
                {t('library.facetModality')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {modalityBuckets.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    onClick={() =>
                      onUpdateFilters({
                        modality: filters.modality === b.value ? undefined : b.value,
                      })
                    }
                    className={chipClass(filters.modality === b.value)}
                  >
                    {b.value} ({b.count})
                  </button>
                ))}
              </div>
            </div>
          )}

          {consumerBuckets.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--text-muted)]">
                {t('library.facetConsumer')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {consumerBuckets.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    onClick={() =>
                      onUpdateFilters({
                        consumer: filters.consumer === b.value ? undefined : b.value,
                      })
                    }
                    className={chipClass(filters.consumer === b.value)}
                  >
                    {b.value} ({b.count})
                  </button>
                ))}
              </div>
            </div>
          )}

          {otherTags.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--text-muted)]">{t('library.facetTags')}</span>
              <div className="flex flex-wrap gap-1.5">
                {otherTags.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    onClick={() =>
                      onUpdateFilters({ tag: filters.tag === b.value ? undefined : b.value })
                    }
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] cursor-pointer ${
                      filters.tag === b.value
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {b.value}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-[var(--border-hairline)] pt-3">
            <Button
              variant="secondary"
              size="xs"
              className="flex-1"
              onClick={() => {
                setOpen(false)
                void onRunRepoJob('validate')
              }}
            >
              <CheckCircle2 className="h-3 w-3" />
              {t('library.validate')}
            </Button>
            <Button
              variant="secondary"
              size="xs"
              className="flex-1"
              disabled={writeDisabled}
              onClick={() => {
                setOpen(false)
                void onRunRepoJob('build')
              }}
            >
              <Hammer className="h-3 w-3" />
              {t('library.buildCatalog')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
