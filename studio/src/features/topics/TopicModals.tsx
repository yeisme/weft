import { useMemo, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import type {
  CreateTopicRequest,
  TopicDTO,
  TopicStatus,
  UpdateTopicRequest,
} from '../../api/endpoints/topics'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { getSwatchLabel } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { parseCommaTags } from '../tasks/taskHelpers'
import {
  TOPIC_COLOR_PRESETS,
  TOPIC_STATUSES,
  topicStatusLabelKey,
} from './topicHelpers'

export { ModuleEditModal, type ModuleEditModalProps } from './ModuleEditModal'

export interface TopicEditModalProps {
  open: boolean
  topic: TopicDTO | null
  readOnly: boolean
  onClose: () => void
  onCreate: (payload: CreateTopicRequest) => Promise<boolean | void>
  onUpdate: (id: string, payload: UpdateTopicRequest) => Promise<boolean | void>
  onDelete: (id: string) => Promise<boolean | void>
}

export function TopicEditModal({
  open,
  topic,
  readOnly,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: TopicEditModalProps) {
  const { t, locale } = useI18n()
  const [name, setName] = useState(topic?.name ?? '')
  const [description, setDescription] = useState(topic?.description ?? '')
  const [color, setColor] = useState(topic?.color || TOPIC_COLOR_PRESETS[0])
  const [status, setStatus] = useState<TopicStatus>(topic?.status ?? 'active')
  const [tagsRaw, setTagsRaw] = useState((topic?.tags ?? []).join(', '))
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const statusOptions = useMemo(
    () => TOPIC_STATUSES.map((s) => ({ value: s, label: t(topicStatusLabelKey(s)) })),
    [t],
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || readOnly) return
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        color,
        status,
        tags: parseCommaTags(tagsRaw),
      }
      const saved = topic ? await onUpdate(topic.id, payload) : await onCreate(payload)
      if (saved === false) return
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={topic ? t('topics.editTopic') : t('topics.newTopic')}
      widthClass="max-w-md"
    >
      <form data-testid="topic-edit-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldName')}</span>
          <input
            autoFocus
            required
            disabled={readOnly}
            data-testid="topic-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('topics.fieldTopicNamePlaceholder')}
            className="h-9 w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)]"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldDesc')}</span>
          <textarea
            rows={3}
            disabled={readOnly}
            data-testid="topic-desc-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('topics.fieldDescPlaceholder')}
            className="w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldColor')}</span>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {TOPIC_COLOR_PRESETS.map((preset) => {
                const selected = color === preset
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={readOnly}
                    data-testid={`topic-color-${preset.replace('#', '')}`}
                    aria-label={`${t('topics.fieldColor')}: ${getSwatchLabel(preset, locale)}`}
                    aria-pressed={selected}
                    onClick={() => setColor(preset)}
                    className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-transform motion-reduce:transition-none ${
                      selected ? 'ring-2 ring-[var(--focus-ring)] ring-offset-2 ring-offset-[var(--bg-surface)]' : ''
                    }`}
                    style={{ backgroundColor: preset }}
                  >
                    {selected && <Check className="h-3 w-3 text-white" />}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldStatus')}</span>
            <CustomSelect value={status} onChange={(v) => setStatus(v as TopicStatus)} options={statusOptions} disabled={readOnly} ariaLabel={t('topics.fieldStatus')} className="w-full" />
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldTags')}</span>
          <input
            disabled={readOnly}
            data-testid="topic-tags-input"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder={t('tasks.fieldTagsPlaceholder')}
            className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)]"
          />
        </label>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          <div>
            {topic && !readOnly && (
              <Button
                size="sm"
                variant="danger"
                data-testid="topic-delete-btn"
                onClick={async () => {
                  if (!confirmDelete) { setConfirmDelete(true); return }
                  const deleted = await onDelete(topic.id)
                  if (deleted === false) return
                  onClose()
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{confirmDelete ? t('common.confirmDelete') : t('common.delete')}</span>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
            {!readOnly && (
              <Button type="submit" size="sm" variant="primary" disabled={saving || !name.trim()} data-testid="topic-save-btn">
                {saving ? t('common.saving') : topic ? t('common.save') : t('common.create')}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  )
}
