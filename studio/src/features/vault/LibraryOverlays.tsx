import { BookmarkPlus } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'

interface LibraryQueryBannerProps {
  query: string
  total: number
  readOnly: boolean
  onSaveSmartFolder: () => void
}

/** Active-query chip with the "save as smart folder" shortcut. Shown while a query filters the grid. */
export function LibraryQueryBanner({ query, total, readOnly, onSaveSmartFolder }: LibraryQueryBannerProps) {
  const { t } = useI18n()
  return (
    <div className="mx-5 mt-3 flex shrink-0 items-center justify-between rounded-[10px] bg-[var(--bg-well)] px-3.5 py-1.5 text-[11px] text-[var(--ink-2)]">
      <span className="truncate font-mono text-[10.5px]">
        {t('common.itemsCount', { count: total })} · {query}
      </span>
      {!readOnly && (
        <button
          type="button"
          onClick={onSaveSmartFolder}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)]"
        >
          <BookmarkPlus className="h-3 w-3" />
          <span>{t('query.saveAsSmartFolder')}</span>
        </button>
      )}
    </div>
  )
}

interface LibraryEmptyStateProps {
  filtered: boolean
  onClear: () => void
}

/** No results for the current query or folder (the first-launch canvas lives in LibraryWelcomeCanvas). */
export function LibraryEmptyState({ filtered, onClear }: LibraryEmptyStateProps) {
  const { t } = useI18n()
  if (!filtered) return null
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 pb-24 text-center">
      <div className="text-sm font-medium text-[var(--ink)]">{t('library.emptyFilteredTitle')}</div>
      <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-2)]">{t('library.emptyFilteredDesc')}</p>
      <Button variant="secondary" onClick={onClear}>
        {t('query.clearAll')}
      </Button>
    </div>
  )
}
