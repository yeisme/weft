import { useState } from 'react'
import { Filter, GitMerge, Pencil, Pin, Trash2 } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { TagPalettePicker } from './TagPalettePicker'

interface TagRowProps {
  tag: TagWithPreviewDTO
  groupOptions: readonly CustomSelectOption[]
  readOnly: boolean
  onOpenPreview: () => void
  onFilter: () => void
  onChangeGroup: (groupId: string) => Promise<void>
  onChangeColor?: (hex: string) => Promise<void>
  onTogglePin: () => Promise<void>
  onRename: (nextName: string) => Promise<void>
  onMerge: (targetName: string) => Promise<void>
  onDelete: () => Promise<void>
}

export function TagRow({
  tag,
  groupOptions,
  readOnly,
  onOpenPreview,
  onFilter,
  onChangeGroup,
  onChangeColor,
  onTogglePin,
  onRename,
  onMerge,
  onDelete,
}: TagRowProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const { lct } = useLibraryCraftT()
  const spt = useM18SpacesT()
  const [mode, setMode] = useState<'idle' | 'rename' | 'merge'>('idle')
  const [draft, setDraft] = useState('')
  const [paletteOpen, setPaletteOpen] = useState(false)

  const palette = (tag.palette ?? []).slice(0, 3)

  const submitRename = async () => {
    const clean = draft.trim().replace(/^#/, '')
    setMode('idle')
    if (clean && clean !== tag.key) await onRename(clean)
  }

  const submitMerge = async () => {
    const clean = draft.trim().replace(/^#/, '')
    setMode('idle')
    if (clean && clean !== tag.key) await onMerge(clean)
  }

  return (
    <div
      data-testid={`tag-row-${tag.key}`}
      data-count={tag.count}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5 text-xs transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] @min-[640px]:grid-cols-[minmax(0,1.5fr)_160px_80px_196px]"
    >
      {/* Below ~640px of table width the row stacks: name | count on top, group | actions beneath. */}
      <div className="col-start-1 row-start-1 min-w-0 @min-[640px]:col-auto @min-[640px]:row-auto">
        {mode === 'rename' ? (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitRename()
                if (e.key === 'Escape') setMode('idle')
              }}
              className="h-6 w-40 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-2 text-xs"
            />
            <Button size="xs" variant="primary" onClick={() => void submitRename()}>
              {t('common.save')}
            </Button>
          </div>
        ) : mode === 'merge' ? (
          <div className="flex items-center gap-1">
            <span className="text-[var(--ink-3)]">#{tag.key} ⇒</span>
            <input
              autoFocus
              data-testid={`tag-row-merge-input-${tag.key}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitMerge()
                if (e.key === 'Escape') setMode('idle')
              }}
              placeholder={t('tags.mergeInto')}
              className="h-6 w-32 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-2 text-xs"
            />
            <Button
              size="xs"
              variant="primary"
              data-testid={`tag-row-merge-submit-${tag.key}`}
              onClick={() => void submitMerge()}
            >
              {t('tags.merge')}
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenPreview}
              className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--ink)] hover:text-[var(--signal)] cursor-pointer"
            >
              {tag.pinned && <Pin className="h-3 w-3 shrink-0 text-[var(--star)]" />}
              <span className="truncate">#{tag.key}</span>
            </button>
            {palette.length > 0 && (
              <span className="inline-flex shrink-0 items-center gap-0.5">
                {palette.map((hex) => (
                  <span
                    key={hex}
                    className="h-2 w-2 rounded-full border border-black/10"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
            )}
            {!readOnly && onChangeColor && (
              <button
                type="button"
                data-testid={`tag-row-palette-trigger-${tag.key}`}
                title={spt('tagColorLabel')}
                aria-label={spt('tagColorLabel')}
                aria-expanded={paletteOpen}
                onClick={() => setPaletteOpen((prev) => !prev)}
                className="inline-flex shrink-0 items-center gap-1 rounded-[4px] px-1 py-0.5 cursor-pointer hover:bg-[var(--bg-hover)]"
              >
                <span
                  className="h-2 w-2 rounded-full border border-[var(--line-strong)]"
                  style={{ backgroundColor: tag.color || 'transparent' }}
                />
              </button>
            )}
          </div>
        )}
        {paletteOpen && !readOnly && onChangeColor && (
          <div className="mt-1.5">
            <TagPalettePicker
              value={tag.color}
              compact
              testIdPrefix={`tag-palette-row-${tag.key}`}
              onChange={(hex) => {
                setPaletteOpen(false)
                void onChangeColor(hex)
              }}
            />
          </div>
        )}
      </div>

      <div className="col-start-1 row-start-2 min-w-0 max-w-[200px] @min-[640px]:col-auto @min-[640px]:row-auto @min-[640px]:max-w-none">
        <CustomSelect
          value={tag.group_id ?? ''}
          disabled={readOnly}
          options={groupOptions}
          variant="compact"
          ariaLabel={lct('tags.groupForTagAria', { tag: tag.key })}
          onChange={(groupId) => void onChangeGroup(groupId)}
        />
      </div>

      <div className="col-start-2 row-start-1 text-right font-mono text-[11px] tabular-nums text-[var(--ink-2)] @min-[640px]:col-auto @min-[640px]:row-auto">
        {tag.count}
      </div>

      <div className="col-start-2 row-start-2 flex items-center justify-end gap-1 @min-[640px]:col-auto @min-[640px]:row-auto">
        <button
          type="button"
          title={ct('tags.filterTag')}
          aria-label={ct('tags.filterTag')}
          onClick={onFilter}
          className="rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
        >
          <Filter className="h-3.5 w-3.5" />
        </button>
        {!readOnly && (
          <>
            <button
              type="button"
              title={tag.pinned ? t('tags.unpin') : t('tags.pin')}
              aria-label={tag.pinned ? t('tags.unpin') : t('tags.pin')}
              onClick={() => void onTogglePin()}
              className={`rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center cursor-pointer ${
                tag.pinned
                  ? 'text-[var(--star)] hover:bg-[var(--bg-active)]'
                  : 'text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)]'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('tags.rename')}
              aria-label={t('tags.rename')}
              onClick={() => {
                setMode('rename')
                setDraft(tag.key)
              }}
              className="rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('tags.merge')}
              aria-label={t('tags.merge')}
              data-testid={`tag-row-merge-${tag.key}`}
              onClick={() => {
                setMode('merge')
                setDraft('')
              }}
              className="rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
            >
              <GitMerge className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('common.delete')}
              aria-label={t('common.delete')}
              onClick={() => void onDelete()}
              className="rounded-[6px] p-1 max-md:min-h-11 max-md:min-w-11 max-md:inline-flex max-md:items-center max-md:justify-center text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
