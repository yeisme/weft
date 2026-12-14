import { Filter, GitMerge, Pencil, Pin, Trash2 } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'

export interface TagCardActionsProps {
  tag: TagWithPreviewDTO
  readOnly: boolean
  onFilter: () => void
  onTogglePin: () => Promise<void>
  onRename: () => void
  onMerge: () => void
  onDelete: () => Promise<void>
}

/** Hover action bar for a tag gallery card. */
export function TagCardActions({
  tag,
  readOnly,
  onFilter,
  onTogglePin,
  onRename,
  onMerge,
  onDelete,
}: TagCardActionsProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()

  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-0.5 rounded-[7px] bg-[var(--bg-surface)]/95 pl-2 opacity-0 backdrop-blur-xs transition-opacity duration-[var(--dur-micro)] group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
      <button
        type="button"
        title={ct('tags.filterTag')}
        aria-label={ct('tags.filterTag')}
        onClick={(e) => {
          e.stopPropagation()
          onFilter()
        }}
        className="rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <Filter className="h-3 w-3" />
      </button>
      {!readOnly && (
        <>
          <button
            type="button"
            title={tag.pinned ? t('tags.unpin') : t('tags.pin')}
            aria-label={tag.pinned ? t('tags.unpin') : t('tags.pin')}
            onClick={(e) => {
              e.stopPropagation()
              void onTogglePin()
            }}
            className={`rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center cursor-pointer ${
              tag.pinned
                ? 'text-[var(--star)] hover:bg-[var(--bg-hover)]'
                : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Pin className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={t('tags.rename')}
            aria-label={t('tags.rename')}
            onClick={(e) => {
              e.stopPropagation()
              onRename()
            }}
            className="rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Pencil className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={t('tags.merge')}
            aria-label={t('tags.merge')}
            onClick={(e) => {
              e.stopPropagation()
              onMerge()
            }}
            className="rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <GitMerge className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={t('common.delete')}
            aria-label={t('common.delete')}
            onClick={(e) => {
              e.stopPropagation()
              void onDelete()
            }}
            className="rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </>
      )}
    </div>
  )
}
