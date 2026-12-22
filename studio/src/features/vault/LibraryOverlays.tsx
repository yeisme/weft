import { RotateCcw, X } from 'lucide-react'
import type { AssetSortMode } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { formatPredicateLabel } from './LibraryActiveFilterBar'
import { extractPredicateTokens, parseQueryTokens, removeQueryToken } from './querySyntax'

interface LibraryEmptyStateProps {
  filtered: boolean
  query?: string
  sort?: AssetSortMode
  onChangeQuery?: (nextQ: string) => void
  onChangeSort?: (nextSort: AssetSortMode) => void
  onClear: () => void
}

/** No results for the current query or folder, with one-click filter relaxation suggestions. */
export function LibraryEmptyState({
  filtered,
  query = '',
  sort = 'newest',
  onChangeQuery,
  onChangeSort,
  onClear,
}: LibraryEmptyStateProps) {
  const { locale, t } = useI18n()
  if (!filtered) return null

  const zh = locale === 'zh-CN'
  const translate = (key: string) => t(key as Parameters<typeof t>[0])
  const predicates = extractPredicateTokens(query)
  const freeText = parseQueryTokens(query)
    .filter((tok) => !tok.isPredicate)
    .map((tok) => tok.raw)
    .join(' ')
    .trim()

  const canRelaxIndividually = Boolean(onChangeQuery) && (predicates.length > 1 || (predicates.length === 1 && Boolean(freeText)))

  return (
    <div
      data-testid="library-empty-filtered"
      className="flex flex-1 flex-col items-center justify-center gap-3.5 p-8 pb-24 text-center"
    >
      <div className="space-y-1">
        <div className="text-sm font-medium text-[var(--ink)]">{t('library.emptyFilteredTitle')}</div>
        <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-2)]">
          {canRelaxIndividually
            ? zh
              ? '当前组合条件较严格，可单点移除其中一项条件快速放宽结果：'
              : 'Your combined filters returned no matches. Remove a single constraint to widen results:'
            : t('library.emptyFilteredDesc')}
        </p>
      </div>

      {canRelaxIndividually && onChangeQuery && (
        <div
          data-testid="empty-recovery-suggestions"
          className="flex max-w-md flex-wrap items-center justify-center gap-1.5"
        >
          {predicates.slice(0, 4).map((tok, idx) => {
            const label = formatPredicateLabel(tok, locale, translate)
            return (
              <button
                key={`${tok.raw}-${idx}`}
                type="button"
                data-testid={`empty-recover-remove-${tok.field}`}
                onClick={() => onChangeQuery(removeQueryToken(query, tok.raw))}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-chip,6px)] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <X className="h-3 w-3 text-[var(--ink-3)]" />
                <span>{zh ? `移除「${label}」` : `Remove "${label}"`}</span>
              </button>
            )
          })}
          {freeText && (
            <button
              type="button"
              data-testid="empty-recover-remove-text"
              onClick={() => onChangeQuery(predicates.map((p) => p.raw).join(' ').trim())}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-chip,6px)] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <X className="h-3 w-3 text-[var(--ink-3)]" />
              <span>{zh ? `移除关键词「${freeText}」` : `Remove "${freeText}"`}</span>
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2">
        {sort !== 'newest' && onChangeSort && (
          <Button size="sm" variant="ghost" onClick={() => onChangeSort('newest')}>
            <RotateCcw className="h-3 w-3" />
            <span>{zh ? '恢复默认排序' : 'Reset sort'}</span>
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={onClear}>
          {t('query.clearAll')}
        </Button>
      </div>
    </div>
  )
}
