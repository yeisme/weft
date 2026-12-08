import { Calendar, Check, Circle, Loader2, Play } from 'lucide-react'
import type { TaskDTO, TaskStatus } from '../../api/endpoints/tasks'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import {
  classifyDueDate,
  formatShortDueDate,
  TASK_STATUSES,
  taskPriorityLabelKey,
  taskPriorityTone,
  taskStatusLabelKey,
} from './taskHelpers'

export interface TaskListViewProps {
  testId: string
  tasks: readonly TaskDTO[]
  emptyText: string
  topicLookup: Map<string, { name: string; color?: string }>
  readOnly: boolean
  runningTaskId: string | null
  onSelectTask: (task: TaskDTO) => void
  onToggleDone: (task: TaskDTO) => void
  onMoveStatus: (task: TaskDTO, nextStatus: TaskStatus) => void
  onRunAgent: (task: TaskDTO) => void
}

export function TaskListView({
  testId,
  tasks,
  emptyText,
  topicLookup,
  readOnly,
  runningTaskId,
  onSelectTask,
  onToggleDone,
  onMoveStatus,
  onRunAgent,
}: TaskListViewProps) {
  const { t } = useI18n()
  const statusSelectOptions = TASK_STATUSES.map((s) => ({
    value: s,
    label: t(taskStatusLabelKey(s)),
  }))

  if (tasks.length === 0) {
    return (
      <div className="mx-auto my-12 max-w-md rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-6 text-center weft-card">
        <p className="text-xs leading-relaxed text-[var(--ink-2)]">{emptyText}</p>
      </div>
    )
  }

  return (
    <div
      data-testid={testId}
      className="weft-card overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] divide-y divide-[var(--line)]"
    >
      {tasks.map((task) => {
        const isDone = task.status === 'done'
        const topic = task.topic_id ? topicLookup.get(task.topic_id) : undefined
        const dueState = isDone ? 'none' : classifyDueDate(task.due_at)
        const dueLabel =
          dueState === 'overdue'
            ? t('tasks.overdue')
            : dueState === 'today'
              ? t('tasks.dueToday')
              : formatShortDueDate(task.due_at)

        return (
          <div
            key={task.id}
            data-testid={`task-row-${task.id}`}
            className="flex flex-wrap items-center gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
          >
            <button
              type="button"
              disabled={readOnly}
              onClick={() => onToggleDone(task)}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border cursor-pointer disabled:opacity-45 ${
                isDone
                  ? 'border-[var(--ok)] bg-[var(--ok)] text-white'
                  : 'border-[var(--line-strong)] bg-[var(--bg-canvas)] text-transparent hover:border-[var(--ink)]'
              }`}
            >
              {isDone ? <Check className="h-2.5 w-2.5 stroke-[2.5]" /> : <Circle className="h-2.5 w-2.5" />}
            </button>

            <button
              type="button"
              onClick={() => onSelectTask(task)}
              className="min-w-0 flex-1 text-left cursor-pointer"
            >
              <div
                className={`truncate text-xs font-medium ${
                  isDone ? 'text-[var(--ink-3)] line-through' : 'text-[var(--ink)]'
                }`}
              >
                {task.title}
              </div>
            </button>

            <Badge tone={taskPriorityTone(task.priority)} className="text-[10px]">
              {t(taskPriorityLabelKey(task.priority))}
            </Badge>

            {topic && (
              <span className="hidden items-center gap-1 text-[11px] text-[var(--ink-2)] md:inline-flex">
                <span
                  className="h-[6px] w-[6px] rounded-full"
                  style={{ backgroundColor: topic.color || 'var(--signal)' }}
                />
                <span className="max-w-[120px] truncate">{topic.name}</span>
              </span>
            )}

            {dueLabel && (
              <span
                className={`inline-flex items-center gap-1 font-mono text-[10px] tabular-nums ${
                  dueState === 'overdue' ? 'text-[var(--danger)]' : 'text-[var(--ink-3)]'
                }`}
              >
                <Calendar className="h-3 w-3" />
                {dueLabel}
              </span>
            )}

            <CustomSelect
              value={task.status}
              onChange={(v) => onMoveStatus(task, v as TaskStatus)}
              options={statusSelectOptions}
              variant="compact"
              disabled={readOnly}
              ariaLabel={t('tasks.fieldStatus')}
              className="w-24"
            />

            {task.assignee_kind === 'agent' && !readOnly && (
              <Button
                size="xs"
                variant="secondary"
                disabled={runningTaskId === task.id}
                data-testid={`task-row-run-agent-${task.id}`}
                onClick={() => onRunAgent(task)}
              >
                {runningTaskId === task.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Play className="h-3 w-3" />
                )}
                <span>{t('tasks.runAgent')}</span>
              </Button>
            )}
          </div>
        )
      })}
    </div>
  )
}
