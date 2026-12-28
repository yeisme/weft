import { useState } from 'react'
import type { CreateTopicModuleRequest, ModuleKind, ModuleStatus, TopicModuleDTO, UpdateTopicModuleRequest } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { AssetField } from '../../components/page/AssetChooser'
import { Choice } from '../../components/page/PageBar'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { FormSheet } from '../../components/ui/FormSheet'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { parseCommaTags } from '../tasks/taskHelpers'
import { MODULE_KINDS, MODULE_STATUSES, moduleKindLabelKey, moduleStatusLabelKey } from './topicHelpers'

export interface ModuleEditModalProps {
  module: TopicModuleDTO | null
  projects: readonly CreatorProjectDTO[]
  /** Those of the library that are at hand, to know what a chosen one looks like. */
  assets: readonly AssetDTO[]
  readOnly: boolean
  onClose: () => void
  onCreate: (payload: CreateTopicModuleRequest) => Promise<boolean | void>
  onUpdate: (moduleId: string, payload: UpdateTopicModuleRequest) => Promise<boolean | void>
  onDelete: (moduleId: string) => Promise<boolean | void>
}

/** A part of a topic: what kind of work it is, how far it got, and what belongs to it. */
export function ModuleEditModal({ module, projects, assets, readOnly, onClose, onCreate, onUpdate, onDelete }: ModuleEditModalProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const [name, setName] = useState(module?.name ?? '')
  const [summary, setSummary] = useState(module?.summary ?? '')
  const [kind, setKind] = useState<ModuleKind>(module?.kind ?? 'design')
  const [status, setStatus] = useState<ModuleStatus>(module?.status ?? 'active')
  const [projectId, setProjectId] = useState(module?.project_id ?? '')
  const [assetIds, setAssetIds] = useState<string[]>(module?.asset_ids ?? [])
  const [tags, setTags] = useState((module?.tags ?? []).join(', '))
  const save = () => {
    const payload = { name: name.trim(), summary: summary.trim(), kind, status, project_id: projectId, asset_ids: assetIds, tags: parseCommaTags(tags) }
    return module ? onUpdate(module.id, payload) : onCreate(payload)
  }
  return (
    <FormSheet testId="module" title={module ? t('topics.editModule') : t('topics.newModule')} yes={module ? t('common.save') : t('common.create')} ready={Boolean(name.trim())} readOnly={readOnly} widthClass="max-w-lg" onClose={onClose} onSubmit={save}
      remove={module ? { ask: zh ? `删除「${module.name}」？` : `Delete “${module.name}”?`, body: zh ? '不能撤销。它的素材、任务和文档都会留下。' : 'This cannot be undone. Its assets, tasks and document stay.', onYes: () => onDelete(module.id) } : undefined}>
      <Field label={t('topics.fieldName')}><Input autoFocus required disabled={readOnly} data-testid="module-name-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('topics.fieldModuleNamePlaceholder')} /></Field>
      <Field label={t('topics.fieldModuleSummary')}><Textarea rows={2} disabled={readOnly} data-testid="module-summary-input" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={t('topics.fieldModuleSummaryPlaceholder')} className="resize-none" /></Field>
      <Field as="div" label={t('topics.fieldKind')}><Choice<ModuleKind> label={t('topics.fieldKind')} value={kind} onChange={setKind} options={MODULE_KINDS.map((value) => ({ value, label: t(moduleKindLabelKey(value)), testId: `module-kind-${value}` }))} /></Field>
      <Field as="div" label={t('topics.fieldStatus')}><Choice<ModuleStatus> label={t('topics.fieldStatus')} value={status} onChange={setStatus} options={MODULE_STATUSES.map((value) => ({ value, label: t(moduleStatusLabelKey(value)), testId: `module-status-${value}` }))} /></Field>
      <Field as="div" label={t('topics.fieldProject')}>
        <CustomSelect value={projectId} onChange={setProjectId} options={[{ value: '', label: t('topics.noProject') }, ...projects.map((p) => ({ value: p.id, label: p.title }))]} disabled={readOnly} ariaLabel={t('topics.fieldProject')} dataTestId="module-project-select" className="w-full" />
      </Field>
      <Field label={t('topics.fieldTags')}><Input disabled={readOnly} data-testid="module-tags-input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('tasks.fieldTagsPlaceholder')} /></Field>
      {!readOnly && <Field as="div" label={t('topics.attachAssets')}><AssetField label={t('topics.attachAssets')} chosen={assetIds} known={assets} onChange={setAssetIds} /></Field>}
    </FormSheet>
  )
}
