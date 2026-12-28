import { useState } from 'react'
import type { CreateTopicRequest, TopicDTO, TopicStatus, UpdateTopicRequest } from '../../api/endpoints/topics'
import { Choice } from '../../components/page/PageBar'
import { FormSheet } from '../../components/ui/FormSheet'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { TagPalettePicker } from '../tags/TagPalettePicker'
import { parseCommaTags } from '../tasks/taskHelpers'
import { TOPIC_COLOR_PRESETS, TOPIC_STATUSES, topicStatusLabelKey } from './topicHelpers'

export { ModuleEditModal, type ModuleEditModalProps } from './ModuleEditModal'

export interface TopicEditModalProps {
  topic: TopicDTO | null
  readOnly: boolean
  onClose: () => void
  onCreate: (payload: CreateTopicRequest) => Promise<boolean | void>
  onUpdate: (id: string, payload: UpdateTopicRequest) => Promise<boolean | void>
  onDelete: (id: string) => Promise<boolean | void>
}

/** What a topic is called, what it is about and how it looks. */
export function TopicEditModal({ topic, readOnly, onClose, onCreate, onUpdate, onDelete }: TopicEditModalProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const [name, setName] = useState(topic?.name ?? '')
  const [description, setDescription] = useState(topic?.description ?? '')
  const [color, setColor] = useState(topic?.color || TOPIC_COLOR_PRESETS[0])
  const [status, setStatus] = useState<TopicStatus>(topic?.status ?? 'active')
  const [tags, setTags] = useState((topic?.tags ?? []).join(', '))
  const save = () => {
    const payload = { name: name.trim(), description: description.trim(), color, status, tags: parseCommaTags(tags) }
    return topic ? onUpdate(topic.id, payload) : onCreate(payload)
  }
  const modules = topic?.modules?.length ?? 0
  return (
    <FormSheet testId="topic" title={topic ? t('topics.editTopic') : t('topics.newTopic')} yes={topic ? t('common.save') : t('common.create')} ready={Boolean(name.trim())} readOnly={readOnly} onClose={onClose} onSubmit={save}
      remove={topic ? {
        ask: zh ? `删除「${topic.name}」？` : `Delete “${topic.name}”?`,
        body: zh ? `它的 ${modules} 个模块会一起删掉，不能撤销。素材和任务都会留下。` : `Its ${modules} modules are deleted with it. This cannot be undone. Assets and tasks stay.`,
        onYes: () => onDelete(topic.id),
      } : undefined}>
      <Field label={t('topics.fieldName')}><Input autoFocus required disabled={readOnly} data-testid="topic-name-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('topics.fieldTopicNamePlaceholder')} /></Field>
      <Field label={t('topics.fieldDesc')}><Textarea rows={2} disabled={readOnly} data-testid="topic-desc-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('topics.fieldDescPlaceholder')} className="resize-none" /></Field>
      <Field as="div" label={t('topics.fieldColor')}><TagPalettePicker value={color} none={false} onChange={setColor} testIdPrefix="topic-color" /></Field>
      <Field as="div" label={t('topics.fieldStatus')}><Choice<TopicStatus> label={t('topics.fieldStatus')} value={status} onChange={setStatus} options={TOPIC_STATUSES.map((value) => ({ value, label: t(topicStatusLabelKey(value)) }))} /></Field>
      <Field label={t('topics.fieldTags')}><Input disabled={readOnly} data-testid="topic-tags-input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('tasks.fieldTagsPlaceholder')} /></Field>
    </FormSheet>
  )
}
