import { useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Bot, Loader2, Play, Trash2, User } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type {
  CreateTaskRequest,
  TaskAgentRun,
  TaskAssigneeKind,
  TaskDTO,
  TaskPriority,
  TaskStatus,
  UpdateTaskRequest,
} from '../../api/endpoints/tasks'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { InspectorContent, useInspectorHost } from '../../app/InspectorSelection'
import type { TopicDTO } from '../../api/endpoints/topics'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { useUIStore } from '../../state/ui'
import { TaskDetailHistory } from './TaskDetailHistory'
import {
  normalizeDateInput,
  parseCommaTags,
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskPriorityLabelKey,
  taskStatusLabelKey,
} from './taskHelpers'

export interface TaskDetailModalProps {
  open: boolean
  task: TaskDTO | null
  /** What a new one is to begin with. */
  initial?: Partial<CreateTaskRequest>
  topics: readonly TopicDTO[]
  agents: readonly AcpAgentDTO[]
  projects?: readonly CreatorProjectDTO[]
  assets?: readonly AssetDTO[]
  readOnly: boolean
  runningAgent?: boolean
  onClose: () => void
  onCreate: (payload: CreateTaskRequest) => Promise<void>
  onUpdate: (id: string, payload: UpdateTaskRequest) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onStageDispatch?: (task: TaskDTO) => void
  onOpenProject?: (projectId: string) => void
}

export function TaskDetailModal({
  open, task, projects = [], assets = [], initial: fresh = {}, topics, agents, readOnly, runningAgent = false,
  onClose, onCreate, onUpdate, onDelete, onStageDispatch, onOpenProject,
}: TaskDetailModalProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const host = useInspectorHost()
  const qc = useQueryClient()
  const embedded = Boolean(host && task)
  const { mbt } = useMdBuildT()
  const descTextareaRef = useRef<HTMLTextAreaElement>(null)

  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description_md ?? '')
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? fresh.status ?? 'todo')
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? fresh.priority ?? 'p2')
  const [dueAt, setDueAt] = useState(normalizeDateInput(task ? task.due_at : fresh.due_at))
  const [topicId, setTopicId] = useState((task ? task.topic_id : fresh.topic_id) ?? '')
  const [moduleId, setModuleId] = useState(task?.module_id ?? '')
  const [assigneeKind, setAssigneeKind] = useState<TaskAssigneeKind>(task?.assignee_kind ?? fresh.assignee_kind ?? 'user')
  const [agentId, setAgentId] = useState(task?.assignee_agent_id || 'weft-byok')
  const [tagsRaw, setTagsRaw] = useState((task?.tags ?? []).join(', '))
  const [projectId, setProjectId] = useState((task ? task.project_id : fresh.project_id) ?? '')
  const [assetIds, setAssetIds] = useState(task?.asset_ids ?? [])
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const selectedTopic = useMemo(() => topics.find((item) => item.id === topicId), [topicId, topics])
  const moduleOptions = useMemo(
    () => [
      { value: '', label: t('tasks.noModule') },
      ...(selectedTopic?.modules ?? []).map((m) => ({ value: m.id, label: m.name })),
    ],
    [selectedTopic?.modules, t],
  )
  const topicOptions = useMemo(
    () => [{ value: '', label: t('tasks.noTopic') }, ...topics.map((tp) => ({ value: tp.id, label: tp.name }))],
    [t, topics],
  )
  const statusOptions = useMemo(() => TASK_STATUSES.map((s) => ({ value: s, label: t(taskStatusLabelKey(s)) })), [t])
  const priorityOptions = useMemo(() => TASK_PRIORITIES.map((p) => ({ value: p, label: t(taskPriorityLabelKey(p)) })), [t])
  const agentOptions = useMemo(() => {
    const enabled = agents.filter((a) => a.enabled)
    return enabled.length === 0 ? [{ value: 'weft-byok', label: 'Weft BYOK' }] : enabled.map((a) => ({ value: a.slug || a.id, label: a.name }))
  }, [agents])

  const common = {
    title: title.trim(),
    description_md: description.trim(),
    status,
    priority,
    due_at: dueAt ? `${dueAt}T23:59:59Z` : '',
    topic_id: topicId || '',
    module_id: topicId ? moduleId || '' : '',
    assignee_kind: assigneeKind,
    assignee_agent_id: assigneeKind === 'agent' ? agentId || 'weft-byok' : '',
    tags: parseCommaTags(tagsRaw),
    project_id: projectId,
    asset_ids: assetIds,
  }
  const [initial] = useState(common)
  const stage = (run?: TaskAgentRun) => {
    if (!task || !onStageDispatch || readOnly || runningAgent || saving || useUIStore.getState().dispatchingTaskId) return
    // Historical runs may store a slug. Use the canonical id for the dispatch picker.
    const agent = run && (agents.find(a => a.id === run.agent_id) ?? agents.find(a => a.slug === run.agent_id))
    const agentId = agent?.id ?? run?.agent_id
    qc.setQueryData(['taskAgentTarget', task.id], run && agentId ? {
      agent_id: agentId, provider_id: run.provider_id, model: run.model,
    } : null)
    if (embedded) useUIStore.getState().revealAiDrawer('thread')
    else onClose()
    onStageDispatch(agentId ? { ...task, assignee_agent_id: agentId } : task)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || readOnly || saving) return
    setError(false)
    setSaving(true)
    try {
      if (task) {
        // The board stays interactive while this form is open. Avoid writing back stale fields.
        const patch = Object.fromEntries(
          Object.entries(common).filter(([key, value]) =>
            JSON.stringify(initial[key as keyof typeof initial]) !== JSON.stringify(value)),
        )
        if (Object.keys(patch).length) await onUpdate(task.id, patch)
      } else await onCreate(common)
      onClose()
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  const form = (
      <form data-testid="task-detail-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldTitle')}</span>
          <Input
            size="lg"
            autoFocus={!embedded}
            required
            disabled={readOnly}
            data-testid="task-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('tasks.fieldTitlePlaceholder')}
          />
        </label>

        <div className={embedded ? 'grid grid-cols-2 gap-3 [&>label]:col-span-2' : 'grid grid-cols-1 gap-3 sm:grid-cols-3'}>
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldStatus')}</span>
            <CustomSelect value={status} onChange={(v) => setStatus(v as TaskStatus)} options={statusOptions} disabled={readOnly} ariaLabel={t('tasks.fieldStatus')} dataTestId="task-status-select" className="w-full" />
          </div>
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldPriority')}</span>
            <CustomSelect value={priority} onChange={(v) => setPriority(v as TaskPriority)} options={priorityOptions} disabled={readOnly} ariaLabel={t('tasks.fieldPriority')} dataTestId="task-priority-select" className="w-full" />
          </div>
          <label className="block space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldDueDate')}</span>
            <Input
              type="date"
              disabled={readOnly}
              data-testid="task-due-input"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
            />
          </label>
        </div>

        <div className={embedded ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 gap-3 sm:grid-cols-2'}>
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldTopic')}</span>
            <CustomSelect value={topicId} onChange={(v) => { setTopicId(v); setModuleId('') }} options={topicOptions} disabled={readOnly} ariaLabel={t('tasks.fieldTopic')} dataTestId="task-topic-select" className="w-full" />
          </div>
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldModule')}</span>
            <CustomSelect value={moduleId} onChange={setModuleId} options={moduleOptions} disabled={readOnly || !topicId} ariaLabel={t('tasks.fieldModule')} dataTestId="task-module-select" className="w-full" />
          </div>
        </div>

        <div className={embedded ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 gap-3 sm:grid-cols-2'}>
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldAssignee')}</span>
            <SegmentedPill<TaskAssigneeKind>
              value={assigneeKind}
              onChange={setAssigneeKind}
              ariaLabel={t('tasks.fieldAssignee')}
              options={[
                { value: 'user', label: t('tasks.assigneeUser'), icon: <User className="h-3 w-3" />, testId: 'task-assignee-user', disabled: readOnly },
                { value: 'agent', label: t('tasks.assigneeAgent'), icon: <Bot className="h-3 w-3" />, testId: 'task-assignee-agent', disabled: readOnly },
              ]}
            />
          </div>
          {assigneeKind === 'agent' && (
            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldAgent')}</span>
              <CustomSelect value={agentId} onChange={setAgentId} options={agentOptions} disabled={readOnly} ariaLabel={t('tasks.fieldAgent')} dataTestId="task-agent-select" className="w-full" />
            </div>
          )}
        </div>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldTags')}</span>
          <Input
            disabled={readOnly}
            data-testid="task-tags-input"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder={t('tasks.fieldTagsPlaceholder')}
          />
        </label>

        <div className="block space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="task-desc-textarea" className="text-[11px] font-medium text-[var(--ink-2)]">
              {t('tasks.fieldDescription')}
            </label>
            {!readOnly && (
              <span className="truncate text-[10px] text-[var(--ink-3)]">
                {mbt('inspector.mentionHint')}
              </span>
            )}
          </div>
          <Textarea
            id="task-desc-textarea"
            ref={descTextareaRef}
            rows={4}
            disabled={readOnly}
            data-testid="task-desc-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('tasks.fieldDescriptionPlaceholder')}
          />
          <MarkdownMentionPopover
            textareaRef={descTextareaRef}
            value={description}
            onChange={setDescription}
            enableSlash={false}
            disabled={readOnly}
          />
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{zh ? '关联项目' : 'Project'}</span>
          <CustomSelect value={projectId} onChange={setProjectId} disabled={readOnly}
            ariaLabel={zh ? '关联项目' : 'Project'} dataTestId="task-project-select" className="w-full"
            options={[
              { value: '', label: zh ? '无项目' : 'No project' },
              ...(projectId && !projects.some(p => p.id === projectId) ? [{ value: projectId, label: projectId }] : []),
              ...projects.map(p => ({ value: p.id, label: p.title || p.id })),
            ]} />
        </div>
        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{zh ? '关联素材' : 'Assets'}</span>
          <div className="flex flex-wrap gap-1">
            {assetIds.map(id => (
              <button key={id} type="button" disabled={readOnly} className="max-w-full truncate rounded-lg bg-[var(--bg-well)] px-2 py-1 text-xs"
                onClick={() => setAssetIds(ids => ids.filter(item => item !== id))}>
                {assets.find(asset => asset.id === id)?.title || id}{!readOnly && ' ×'}
              </button>
            ))}
          </div>
          {!readOnly && <CustomSelect value="" onChange={id => setAssetIds(ids => [...new Set([...ids, id])])}
            ariaLabel={zh ? '添加素材' : 'Add asset'} placeholder={zh ? '添加最近的素材' : 'Add recent asset'}
            dataTestId="task-asset-select" className="w-full"
            options={assets.filter(a => !assetIds.includes(a.id)).map(a => ({ value: a.id, label: a.title || a.id }))} />}
        </div>
        {task && embedded && <TaskDetailHistory id={task.id} agents={agents} onRetry={!readOnly && onStageDispatch && !runningAgent && !saving ? stage : undefined} />}
        {task?.project_id && onOpenProject && (
          <div className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-2">
            <span className="text-[11px] text-[var(--ink-2)]">
              {task.source_md_line ? t('tasks.syncedFromLine', { line: task.source_md_line }) : t('tasks.openLinkedProject')}
            </span>
            <Button size="xs" variant="secondary" data-testid="task-open-project-btn" onClick={() => { onClose(); onOpenProject(task.project_id!) }}>
              <span>{t('tasks.openLinkedProject')}</span>
              <ArrowUpRight className="h-3 w-3" />
            </Button>
          </div>
        )}

        {error && <p role="alert" className="text-xs text-[var(--danger)]">{t('common.actionFailed')}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {task && !readOnly && (
              <Button
                size="sm"
                variant="danger"
                disabled={saving}
                data-testid="task-delete-btn"
                onClick={async () => {
                  if (!confirmDelete) { setConfirmDelete(true); return }
                  setSaving(true)
                  try {
                    await onDelete(task.id)
                    onClose()
                  } catch {
                    setError(true)
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{confirmDelete ? t('common.confirmDelete') : t('common.delete')}</span>
              </Button>
            )}
            {task && !readOnly && onStageDispatch && (
              <Button size="sm" variant="secondary" disabled={runningAgent || saving} data-testid="task-modal-run-agent-btn" onClick={() => stage()}>
                {runningAgent ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                <span>{runningAgent ? t('tasks.runningAgent') : t('tasks.runAgent')}</span>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
            {!readOnly && (
              <Button type="submit" size="sm" variant="primary" disabled={saving || !title.trim()} data-testid="task-save-btn">
                {saving ? t('common.saving') : task ? t('common.save') : t('common.create')}
              </Button>
            )}
          </div>
        </div>
      </form>
  )
  if (embedded && task) {
    return (
      <InspectorContent title={task.title} entity={{ kind: 'task', id: task.id, title: task.title }}>
        <section data-testid="task-detail-panel" className="h-full overflow-y-auto p-3">
          {form}
        </section>
      </InspectorContent>
    )
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? t('tasks.editTask') : t('tasks.newTask')}
      subtitle={task?.source_md_line ? t('tasks.syncedFromLine', { line: task.source_md_line }) : undefined}
      widthClass="max-w-xl"
    >
      {form}
    </Modal>
  )
}
