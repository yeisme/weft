import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Layers } from 'lucide-react'
import type { SolutionSummaryDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { useI18n, type StudioLocale } from '../../i18n'
import { maturityTone, rightsTone } from './badges'

export type SortField = 'title' | 'category' | 'maturity' | 'roles' | 'version'
export type SortDir = 'asc' | 'desc'

interface SolutionTableProps {
  items: SolutionSummaryDTO[]
  selectedKey?: string
  activeCategory?: string
  loading?: boolean
  onSelect: (sol: SolutionSummaryDTO) => void
  onOpenDesigner: (sol: SolutionSummaryDTO) => void
  onToggleCategory?: (category: string | undefined) => void
}

function localizedTitle(
  sol: SolutionSummaryDTO,
  locale: StudioLocale,
): { primary: string; secondary?: string } {
  const en = sol.locales?.en?.title
  const zh = sol.locales?.['zh-CN']?.title
  if (locale === 'zh-CN') {
    if (zh && en && zh !== en) return { primary: zh, secondary: en }
    return { primary: zh || en || sol.key.id }
  }
  if (en && zh && en !== zh) return { primary: en, secondary: zh }
  return { primary: en || zh || sol.key.id }
}

export function SolutionTable({
  items,
  selectedKey,
  activeCategory,
  loading,
  onSelect,
  onOpenDesigner,
  onToggleCategory,
}: SolutionTableProps) {
  const { locale, t } = useI18n()
  const [sortField, setSortField] = useState<SortField>('category')
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir('asc')
    }
  }

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of items) {
      map.set(item.category, (map.get(item.category) ?? 0) + 1)
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1])
  }, [items])

  const sorted = useMemo(() => {
    const copy = [...items]
    const mult = sortDir === 'asc' ? 1 : -1
    copy.sort((a, b) => {
      switch (sortField) {
        case 'title':
          return (
            localizedTitle(a, locale).primary.localeCompare(localizedTitle(b, locale).primary) *
            mult
          )
        case 'category':
          return (
            a.category.localeCompare(b.category) * mult ||
            a.key.id.localeCompare(b.key.id)
          )
        case 'maturity':
          return a.maturity.localeCompare(b.maturity) * mult
        case 'roles':
          return (a.role_count - b.role_count) * mult
        case 'version':
          return a.version.localeCompare(b.version) * mult
      }
    })
    return copy
  }, [items, locale, sortDir, sortField])

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-40" />
    return sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Interactive category filter pills with horizontal fade */}
      {(categoryCounts.length > 0 || activeCategory) && (
        <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-1.5">
          <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted)]">
            {t('library.groups')}:
          </span>
          <div className="weft-scroll-fade-r flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pr-7">
            {activeCategory && onToggleCategory && (
              <button
                type="button"
                onClick={() => onToggleCategory(undefined)}
                className="inline-flex shrink-0 items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {t('library.allGroups')}
              </button>
            )}
            {categoryCounts.map(([cat, count]) => {
              const isActive = activeCategory === cat
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onToggleCategory?.(isActive ? undefined : cat)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[var(--info-border)] bg-[var(--info-bg)] font-semibold text-[var(--info)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{cat}</span>
                  <span className="tabular-nums opacity-75">{count}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[11px] font-medium text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort('title')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colSolution')} {renderSortIcon('title')}
                </button>
              </th>
              <th className="w-28 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort('category')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colCategory')} {renderSortIcon('category')}
                </button>
              </th>
              <th className="w-20 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort('roles')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colRoles')} {renderSortIcon('roles')}
                </button>
              </th>
              <th className="w-44 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort('maturity')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colMaturityRights')} {renderSortIcon('maturity')}
                </button>
              </th>
              <th className="w-28 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort('version')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colVersion')} {renderSortIcon('version')}
                </button>
              </th>
              <th className="w-24 px-3 py-2.5 text-right">{t('library.colStatus')}</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--border-hairline)]">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-xs text-[var(--text-muted)]">
                  {t('library.loadingSolutions')}
                </td>
              </tr>
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-xs text-[var(--text-muted)]">
                  {t('library.noMatches')}
                </td>
              </tr>
            ) : (
              sorted.map((sol) => {
                const rowKey = `${sol.key.repo}/${sol.key.package}/${sol.key.id}`
                const isSelected = selectedKey === rowKey
                const titles = localizedTitle(sol, locale)
                const hasZhLocale = Boolean(sol.locales?.['zh-CN'])
                return (
                  <tr
                    key={rowKey}
                    onClick={() => onSelect(sol)}
                    onDoubleClick={() => onOpenDesigner(sol)}
                    className={`transition-colors cursor-pointer ${
                      isSelected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[var(--text-primary)]">
                            {titles.primary}
                          </span>
                          {titles.secondary && (
                            <span className="truncate text-[11px] text-[var(--text-muted)]">
                              {titles.secondary}
                            </span>
                          )}
                        </div>
                        <span className="mt-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                          {sol.key.package}/{sol.key.id}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone="neutral" className="font-mono">
                        {sol.category}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={sol.role_count > 1 ? 'info' : 'neutral'}>
                        <Layers className="h-3 w-3" />
                        {sol.role_count}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={maturityTone(sol.maturity)}>{sol.maturity}</Badge>
                        <Badge tone={rightsTone(sol.rights)}>{sol.rights}</Badge>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                      {sol.version}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {hasZhLocale ? (
                        <Badge tone="neutral" title="Has zh-CN display metadata">
                          en · zh
                        </Badge>
                      ) : (
                        <Badge tone="amber" title="Missing zh-CN display metadata">
                          en only
                        </Badge>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
