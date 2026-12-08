import { useState } from 'react'
import { GitMerge, Pencil, Pin, Trash2 } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'

interface TagRowProps {
  tag: TagWithPreviewDTO
  groupOptions: readonly CustomSelectOption[]
  readOnly: boolean
  onFilter: () => void
  onChangeGroup: (groupId: string) => Promise<void>
  onTogglePin: () => Promise<void>
  onRename: (nextName: string) => Promise<void>
  onMerge: (targetName: string) => Promise<void>
  onDelete: () => Promise<void>
}

export function TagRow({
  tag,
  groupOptions,
  readOnly,
  onFilter,
  onChangeGroup,
  onTogglePin,
  onRename,
  onMerge,
  onDelete,
}: TagRowProps) {
  const { t } = useI18n()
  const [mode, setMode] = useState<'idle' | 'rename' | 'merge'>('idle')
  const [draft, setDraft] = useState('')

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
      className="grid grid-cols-[minmax(0,1.5fr)_160px_80px_180px] items-center gap-3 px-3 py-2 text-xs hover:bg-[var(--bg-hover)]"
    >
      <div className="min-w-0">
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
              className="h-6 w-40 rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-1.5 text-xs focus:outline-none"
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
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitMerge()
                if (e.key === 'Escape') setMode('idle')
              }}
              placeholder={t('tags.mergeInto')}
              className="h-6 w-32 rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-1.5 text-xs focus:outline-none"
            />
            <Button size="xs" variant="primary" onClick={() => void submitMerge()}>
              {t('tags.merge')}
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onFilter}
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
          </div>
        )}
      </div>

      <div>
        <CustomSelect
          value={tag.group_id ?? ''}
          disabled={readOnly}
          options={groupOptions}
          variant="compact"
          ariaLabel={`Group for ${tag.key}`}
          onChange={(groupId) => void onChangeGroup(groupId)}
        />
      </div>

      <div className="text-right font-mono text-[11px] tabular-nums text-[var(--ink-2)]">
        {tag.count}
      </div>

      <div className="flex items-center justify-end gap-1">
        {!readOnly && (
          <>
            <button
              type="button"
              title={tag.pinned ? t('tags.unpin') : t('tags.pin')}
              onClick={() => void onTogglePin()}
              className={`rounded-[4px] p-1 cursor-pointer ${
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
              onClick={() => {
                setMode('rename')
                setDraft(tag.key)
              }}
              className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('tags.merge')}
              onClick={() => {
                setMode('merge')
                setDraft('')
              }}
              className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
            >
              <GitMerge className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('common.delete')}
              onClick={() => void onDelete()}
              className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
