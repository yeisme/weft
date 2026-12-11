import { LayoutGrid, List, Sparkles } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'

export type TagsViewMode = 'gallery' | 'table'

export interface TagsPageActionsProps {
  viewMode: TagsViewMode
  onChangeView: (mode: TagsViewMode) => void
  untaggedCount: number
  readOnly: boolean
  onOpenUntagged: () => void
  onAutoTagUntagged: () => void
}

export function TagsPageActions({
  viewMode,
  onChangeView,
  untaggedCount,
  readOnly,
  onOpenUntagged,
  onAutoTagUntagged,
}: TagsPageActionsProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const { lct } = useLibraryCraftT()

  return (
    <>
      <SegmentedPill<TagsViewMode>
        value={viewMode}
        onChange={onChangeView}
        size="xs"
        ariaLabel={lct('tags.viewToggleAria')}
        options={[
          {
            value: 'gallery',
            label: ct('tags.viewGallery'),
            icon: <LayoutGrid className="h-3 w-3" />,
            testId: 'tags-view-gallery',
          },
          {
            value: 'table',
            label: ct('tags.viewTable'),
            icon: <List className="h-3 w-3" />,
            testId: 'tags-view-table',
          },
        ]}
      />

      <button
        type="button"
        onClick={onOpenUntagged}
        className="inline-flex h-7 items-center gap-1.5 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
      >
        <span>{t('tags.untagged')}</span>
        <span className="font-mono text-[11px] tabular-nums text-[var(--ink)]">{untaggedCount}</span>
      </button>

      {!readOnly && (
        <Button size="sm" variant="primary" onClick={onAutoTagUntagged}>
          <Sparkles className="h-3.5 w-3.5" />
          <span>{t('tags.autoTagUntagged')}</span>
        </Button>
      )}
    </>
  )
}
