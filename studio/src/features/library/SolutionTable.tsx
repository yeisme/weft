import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Layers } from 'lucide-react'
import type { SolutionSummaryDTO } from '../../api/types.gen'
import { useI18n, type StudioLocale } from '../../i18n'
import { getCategoryLabel } from './GalleryGrid'

export type SortField = 'title' | 'category' | 'maturity' | 'roles' | 'version'
export type SortDir = 'asc' | 'desc'

interface SolutionTableProps {
  items: SolutionSummaryDTO[]
  selectedKey?: string
  loading?: boolean
  onSelect: (sol: SolutionSummaryDTO) => void
  onOpenDesigner: (sol: SolutionSummaryDTO) => void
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
  loading,
  onSelect,
  onOpenDesigner,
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
    <div className="weft-card overflow-hidden rounded-3xl">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="border-b border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-muted)]">
            <tr>
              <th className="px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => toggleSort('title')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colSolution')} {renderSortIcon('title')}
                </button>
              </th>
              <th className="w-32 px-4 py-3.5">
                <button
                  type="button"
                  onClick={() => toggleSort('category')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colCategory')} {renderSortIcon('category')}
                </button>
              </th>
              <th className="w-24 px-4 py-3.5">
                <button
                  type="button"
                  onClick={() => toggleSort('roles')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colRoles')} {renderSortIcon('roles')}
                </button>
              </th>
              <th className="w-28 px-4 py-3.5">
                <button
                  type="button"
                  onClick={() => toggleSort('version')}
                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t('library.colVersion')} {renderSortIcon('version')}
                </button>
              </th>
              <th className="w-24 px-5 py-3.5 text-right">{t('library.colStatus')}</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--border-hairline)]">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-5 py-16 text-center text-xs text-[var(--text-muted)]">
                  {t('library.loadingSolutions')}
                </td>
              </tr>
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-16 text-center text-xs text-[var(--text-muted)]">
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
                    onClick={() => onOpenDesigner(sol)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      onSelect(sol)
                    }}
                    className={`transition-colors cursor-pointer ${
                      isSelected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]/60'
                    }`}
                  >
                    <td className="px-5 py-3.5">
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
                        <span className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                          {sol.key.package}/{sol.key.id}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[var(--text-secondary)]">
                      {getCategoryLabel(sol.category, t)}
                    </td>
                    <td className="px-4 py-3.5 text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Layers className="h-3 w-3 opacity-65" />
                        {sol.role_count}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      v{sol.version}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-[11px] text-[var(--text-muted)]">
                      {hasZhLocale ? '中 / EN' : 'EN'}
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
