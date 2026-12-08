import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Bot, Loader2, Play, Trash2, User } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type {
  CreateTaskRequest,
  TaskAssigneeKind,
  TaskDTO,
  TaskPriority,
  TaskStatus,
  UpdateTaskRequest,
} from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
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
  initialStatus?: TaskStatus
  topics: readonly TopicDTO[]
  agents: readonly AcpAgentDTO[]
  readOnly: boolean
  runningAgent?: boolean
  onClose: () => void
  onCreate: (payload: CreateTaskRequest) => Promise<void>
  onUpdate: (id: string, payload: UpdateTaskRequest) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onRunAgent?: (task: TaskDTO) => Promise<void>
  onOpenProject?: (projectId: string) => void
}

export function TaskDetailModal({
  open, task, initialStatus = 'todo', topics, agents, readOnly, runningAgent = false,
  onClose, onCreate, onUpdate, onDelete, onRunAgent, onOpenProject,
}: TaskDetailModalProps) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const descTextareaRef = useRef<HTMLTextAreaElement>(null)

  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description_md ?? '')
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? initialStatus)
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'p2')
  const [dueAt, setDueAt] = useState(normalizeDateInput(task?.due_at))
  const [topicId, setTopicId] = useState(task?.topic_id ?? '')
  const [moduleId, setModuleId] = useState(task?.module_id ?? '')
  const [assigneeKind, setAssigneeKind] = useState<TaskAssigneeKind>(task?.assignee_kind ?? 'user')
  const [agentId, setAgentId] = useState(task?.assignee_agent_id || 'weft-byok')
  const [tagsRaw, setTagsRaw] = useState((task?.tags ?? []).join(', '))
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || readOnly) return
    setSaving(true)
    try {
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
      }
      if (task) await onUpdate(task.id, common)
      else await onCreate(common)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? t('tasks.editTask') : t('tasks.newTask')}
      subtitle={task?.source_md_line ? t('tasks.syncedFromLine', { line: task.source_md_line }) : undefined}
      widthClass="max-w-xl"
    >
      <form data-testid="task-detail-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldTitle')}</span>
          <input
            autoFocus
            required
            disabled={readOnly}
            data-testid="task-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('tasks.fieldTitlePlaceholder')}
            className="h-9 w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldStatus')}</span>
            <CustomSelect value={status} onChange={(v) => setStatus(v as TaskStatus)} options={statusOptions} disabled={readOnly} ariaLabel={t('tasks.fieldStatus')} dataTestId="task-status-select" className="w-full" />
          </div>
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldPriority')}</span>
            <CustomSelect value={priority} onChange={(v) => setPriority(v as TaskPriority)} options={priorityOptions} disabled={readOnly} ariaLabel={t('tasks.fieldPriority')} dataTestId="task-priority-select" className="w-full" />
          </div>
          <label className="block space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldDueDate')}</span>
            <input
              type="date"
              disabled={readOnly}
              data-testid="task-due-input"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldTopic')}</span>
            <CustomSelect value={topicId} onChange={(v) => { setTopicId(v); setModuleId('') }} options={topicOptions} disabled={readOnly} ariaLabel={t('tasks.fieldTopic')} dataTestId="task-topic-select" className="w-full" />
          </div>
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldModule')}</span>
            <CustomSelect value={moduleId} onChange={setModuleId} options={moduleOptions} disabled={readOnly || !topicId} ariaLabel={t('tasks.fieldModule')} dataTestId="task-module-select" className="w-full" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('tasks.fieldTags')}</span>
          <input
            disabled={readOnly}
            data-testid="task-tags-input"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder={t('tasks.fieldTagsPlaceholder')}
            className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
        </label>

        <div className="block space-y-1">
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
          <textarea
            id="task-desc-textarea"
            ref={descTextareaRef}
            rows={4}
            disabled={readOnly}
            data-testid="task-desc-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('tasks.fieldDescriptionPlaceholder')}
            className="w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
          <MarkdownMentionPopover
            textareaRef={descTextareaRef}
            value={description}
            onChange={setDescription}
            enableSlash={false}
            disabled={readOnly}
          />
        </div>

        {task?.project_id && onOpenProject && (
          <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2">
            <span className="text-[11px] text-[var(--ink-2)]">
              {task.source_md_line ? t('tasks.syncedFromLine', { line: task.source_md_line }) : t('tasks.openLinkedProject')}
            </span>
            <Button size="xs" variant="secondary" data-testid="task-open-project-btn" onClick={() => { onClose(); onOpenProject(task.project_id!) }}>
              <span>{t('tasks.openLinkedProject')}</span>
              <ArrowUpRight className="h-3 w-3" />
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3.5">
          <div className="flex items-center gap-1.5">
            {task && !readOnly && (
              <Button
                size="sm"
                variant="danger"
                data-testid="task-delete-btn"
                onClick={async () => {
                  if (!confirmDelete) { setConfirmDelete(true); return }
                  await onDelete(task.id)
                  onClose()
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{confirmDelete ? t('common.confirmDelete') : t('common.delete')}</span>
              </Button>
            )}
            {task && task.assignee_kind === 'agent' && !readOnly && onRunAgent && (
              <Button size="sm" variant="secondary" disabled={runningAgent} data-testid="task-modal-run-agent-btn" onClick={() => void onRunAgent(task)}>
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
    </Modal>
  )
}
