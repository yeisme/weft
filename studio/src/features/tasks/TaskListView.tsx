import { useMemo, useState } from 'react'
import { Calendar, Check, Circle, Flame, Loader2, Play, Plus } from 'lucide-react'
import type { TaskDTO, TaskStatus } from '../../api/endpoints/tasks'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import {
  classifyDueDate,
  formatShortDueDate,
  isTodayFocusTask,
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
  onStageDispatch: (task: TaskDTO) => void
  onQuickAddTask?: (title: string) => Promise<void>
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
  onStageDispatch,
  onQuickAddTask,
}: TaskListViewProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const [quickTitle, setQuickTitle] = useState('')
  const [adding, setAdding] = useState(false)
  const [scope, setScope] = useState<'all' | 'today'>('all')

  const statusSelectOptions = useMemo(
    () => TASK_STATUSES.map((s) => ({ value: s, label: t(taskStatusLabelKey(s)) })),
    [t],
  )

  const todayTasks = useMemo(() => tasks.filter(isTodayFocusTask), [tasks])
  const visibleTasks = scope === 'today' ? todayTasks : tasks

  const submitQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = quickTitle.trim()
    if (!clean || readOnly || !onQuickAddTask || adding) return
    setAdding(true)
    try {
      await onQuickAddTask(clean)
      setQuickTitle('')
    } catch {
      // Creation reports its error centrally. Keep the draft for retry.
    } finally {
      setAdding(false)
    }
  }

  return (
    <div data-testid={testId} className="space-y-3">
      {/* Inline Quick-Add + Scope Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {!readOnly && onQuickAddTask ? (
          <form
            onSubmit={(e) => void submitQuickAdd(e)}
            className="flex min-w-[240px] flex-1 items-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-1.5 shadow-2xs focus-within:border-[var(--line-strong)]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
            <input
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              data-testid="checklist-quick-add-input"
              placeholder={st('canvas.checklistQuickAdd')}
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
            />
            <Button
              type="submit"
              size="xs"
              variant="primary"
              disabled={adding || !quickTitle.trim()}
              data-testid="checklist-quick-add-btn"
            >
              {st('canvas.checklistQuickAddBtn')}
            </Button>
          </form>
        ) : (
          <div />
        )}

        <SegmentedPill<'all' | 'today'>
          value={scope}
          onChange={setScope}
          size="xs"
          options={[
            { value: 'all', label: st('canvas.checklistFilterAll'), count: tasks.length, testId: 'checklist-filter-all' },
            {
              value: 'today',
              label: st('canvas.checklistFilterToday'),
              icon: <Flame className="h-3 w-3" />,
              count: todayTasks.length,
              testId: 'checklist-filter-today',
            },
          ]}
        />
      </div>

      {visibleTasks.length === 0 ? (
        <div className="mx-auto my-10 max-w-md rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-6 text-center weft-card">
          <p className="text-xs leading-relaxed text-[var(--ink-2)]">
            {scope === 'today' ? t('tasks.emptyToday') : emptyText}
          </p>
        </div>
      ) : (
        <div className="at-task-ledger weft-card overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] divide-y divide-[var(--line)]">
          {visibleTasks.map((task) => {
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
                  data-testid={`task-row-toggle-${task.id}`}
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

                {!readOnly && (
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={runningTaskId === task.id}
                    data-testid={`task-row-run-agent-${task.id}`}
                    onClick={() => onStageDispatch(task)}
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
      )}
    </div>
  )
}
