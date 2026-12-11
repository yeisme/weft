import { useState } from 'react'
import { Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import type { TagGroupDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { DEFAULT_SWATCH_HEX, getSwatchLabel, PAPER_SWATCH_HEXES } from '../../design/swatches'
import { useTagsAiT } from './tagsAiCopy'

const GROUP_DOTS = PAPER_SWATCH_HEXES

export type TagsSortMode = 'usage' | 'name'
type PrimaryTagFilter = 'all' | 'pinned' | 'orphans'

export interface TagsToolbarProps {
  totalCount: number
  pinnedCount: number
  orphanCount: number
  groups: TagGroupDTO[]
  activeGroup: string
  sortBy: TagsSortMode
  sortOptions: readonly CustomSelectOption[]
  filter: string
  readOnly: boolean
  onSelectGroup: (group: string) => void
  onCreateGroup: (name: string, color: string) => Promise<void>
  onDeleteGroup: (groupId: string) => Promise<void>
  onChangeSort: (sort: TagsSortMode) => void
  onChangeFilter: (next: string) => void
  /** Opens the AI auto-classify drawer from the toolbar (hidden in read-only mode). */
  onAutoOrganize?: () => void
}

export function TagsToolbar({
  totalCount,
  pinnedCount,
  orphanCount,
  groups,
  activeGroup,
  sortBy,
  sortOptions,
  filter,
  readOnly,
  onSelectGroup,
  onCreateGroup,
  onDeleteGroup,
  onChangeSort,
  onChangeFilter,
  onAutoOrganize,
}: TagsToolbarProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const { lct } = useLibraryCraftT()
  const spt = useM18SpacesT()
  const ai = useTagsAiT()
  const { locale } = useI18n()
  const [addingGroup, setAddingGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupColor, setNewGroupColor] = useState<string>(DEFAULT_SWATCH_HEX)

  const primaryFilterValue: PrimaryTagFilter | '' =
    activeGroup === 'all' || activeGroup === 'pinned' || activeGroup === 'orphans'
      ? activeGroup
      : ''

  const submitGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = newGroupName.trim()
    if (!clean) return
    await onCreateGroup(clean, newGroupColor)
    setNewGroupName('')
    setAddingGroup(false)
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedPill<PrimaryTagFilter | ''>
          value={primaryFilterValue}
          onChange={(val) => {
            if (val) onSelectGroup(val)
          }}
          size="xs"
          ariaLabel={lct('tags.filterTabsAria')}
          options={[
            {
              value: 'all',
              label: lct('tags.filterAll'),
              count: totalCount,
              testId: 'tags-tab-all',
            },
            {
              value: 'pinned',
              label: lct('tags.filterPinned'),
              count: pinnedCount,
              testId: 'tags-tab-pinned',
            },
            {
              value: 'orphans',
              label: lct('tags.filterOrphans'),
              count: orphanCount,
              testId: 'tags-tab-orphans',
            },
          ]}
        />

        {groups.map((grp) => (
          <span key={grp.id} className="inline-flex items-center">
            <button
              type="button"
              onClick={() => onSelectGroup(grp.id)}
              aria-pressed={activeGroup === grp.id}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-[background-color,border-color,color,box-shadow] duration-150 cursor-pointer ${
                activeGroup === grp.id
                  ? 'border-[var(--line-strong)] bg-[var(--bg-surface)] font-medium text-[var(--ink)] shadow-2xs'
                  : 'border-transparent text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              <span
                aria-hidden
                className={`h-[7px] w-[7px] rounded-full transition-shadow duration-150 ${
                  activeGroup === grp.id ? 'ring-2 ring-[var(--bg-canvas)] ring-offset-1' : ''
                }`}
                style={{ backgroundColor: grp.color }}
              />
              <span>{grp.name}</span>
            </button>
            {!readOnly && activeGroup === grp.id && (
              <button
                type="button"
                aria-label={lct('tags.deleteGroupAria', { name: grp.name })}
                onClick={() => void onDeleteGroup(grp.id)}
                className="ml-0.5 rounded-full p-1 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}

        {!readOnly && !addingGroup && (
          <button
            type="button"
            onClick={() => setAddingGroup(true)}
            className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>{t('tags.newGroup')}</span>
          </button>
        )}

        {!readOnly && onAutoOrganize && (
          <>
            <span aria-hidden className="mx-0.5 hidden h-4 w-px bg-[var(--line)] sm:inline-block" />
            <button
              type="button"
              onClick={onAutoOrganize}
              data-testid="tags-toolbar-auto-organize"
              title={ai('tagsAi.buttonTitle')}
              aria-label={ai('tagsAi.buttonAria')}
              className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)] cursor-pointer"
            >
              <Sparkles className="h-3 w-3" />
              <span>{ai('tagsAi.button')}</span>
            </button>
          </>
        )}

        {addingGroup && (
          <form onSubmit={(e) => void submitGroup(e)} className="inline-flex items-center gap-1.5">
            <input
              autoFocus
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder={t('tags.groupNamePlaceholder')}
              className="h-7 w-28 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-xs focus:border-[var(--line-strong)] focus:outline-none"
            />
            <div
              role="radiogroup"
              aria-label={spt('tagPaletteAria')}
              className="flex max-w-[176px] flex-wrap items-center gap-1"
            >
              {GROUP_DOTS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={spt('tagColorAria', { name: getSwatchLabel(hex, locale) })}
                title={getSwatchLabel(hex, locale)}
                aria-checked={newGroupColor === hex}
                role="radio"
                onClick={() => setNewGroupColor(hex)}
                style={{ backgroundColor: hex }}
                className={`h-3.5 w-3.5 shrink-0 rounded-full transition-shadow duration-150 cursor-pointer ${
                  newGroupColor === hex ? 'ring-2 ring-[var(--focus-ring)] ring-offset-1' : ''
                }`}
              />
              ))}
            </div>
            <Button size="xs" type="submit" variant="primary">
              {t('common.add')}
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setAddingGroup(false)}>
              {t('common.cancel')}
            </Button>
          </form>
        )}
      </div>

      <div className="flex items-center gap-2">
        <CustomSelect
          value={sortBy}
          onChange={(val) => onChangeSort(val as TagsSortMode)}
          options={sortOptions}
          variant="compact"
          ariaLabel={ct('tags.sortLabel')}
          dataTestId="tags-sort-select"
          className="w-32"
        />
        <div className="flex h-7 w-48 items-center gap-1.5 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5">
          <Search className="h-3 w-3 text-[var(--ink-3)]" />
          <input
            value={filter}
            onChange={(e) => onChangeFilter(e.target.value)}
            placeholder={t('tags.searchPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
        </div>
      </div>
    </>
  )
}
