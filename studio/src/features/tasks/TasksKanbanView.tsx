import { useState } from 'react'
import { ArrowLeft, ArrowRight, Bot, Calendar, Plus } from 'lucide-react'
import type { TaskDTO, TaskStatus } from '../../api/endpoints/tasks'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { taskPriorityTone } from './taskHelpers'

export interface TasksKanbanViewProps {
  tasks: readonly TaskDTO[]
  topicLookup: Map<string, { name: string; color?: string }>
  readOnly: boolean
  runningTaskId: string | null
  onSelectTask: (task: TaskDTO) => void
  onMoveStatus: (task: TaskDTO, nextStatus: TaskStatus) => void
  onStageDispatch: (task: TaskDTO) => void
  onQuickAddTask: (title: string, status: TaskStatus) => Promise<void>
}

export function TasksKanbanView({
  tasks,
  topicLookup,
  readOnly,
  runningTaskId,
  onSelectTask,
  onMoveStatus,
  onStageDispatch,
  onQuickAddTask,
}: TasksKanbanViewProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const [drafts, setDrafts] = useState<Record<TaskStatus, string>>({
    todo: '',
    in_progress: '',
    review: '',
    done: '',
  })
  const [submitting, setSubmitting] = useState<TaskStatus | null>(null)

  const columns: Array<{ status: TaskStatus; label: string; dot: string }> = [
    { status: 'todo', label: m20t('tasks.kanbanTodo'), dot: 'var(--ink-3)' },
    { status: 'in_progress', label: m20t('tasks.kanbanInProgress'), dot: 'var(--signal)' },
    { status: 'done', label: m20t('tasks.kanbanDone'), dot: 'var(--ok)' },
  ]

  const submitQuickAdd = async (status: TaskStatus) => {
    const title = drafts[status].trim()
    if (!title || readOnly || submitting) return
    setSubmitting(status)
    try {
      await onQuickAddTask(title, status)
      setDrafts((prev) => ({ ...prev, [status]: '' }))
    } finally {
      setSubmitting(null)
    }
  }

  return (
    <div
      data-testid="tasks-kanban-board"
      aria-label={m20t('tasks.kanbanAria')}
      className="grid grid-cols-1 gap-4 md:grid-cols-3"
    >
      {columns.map((col, colIdx) => {
        const colTasks = tasks.filter((item) => item.status === col.status)
        const prevStatus = colIdx > 0 ? columns[colIdx - 1].status : null
        const nextStatus = colIdx < columns.length - 1 ? columns[colIdx + 1].status : null
        const prevLabel = colIdx > 0 ? columns[colIdx - 1].label : ''
        const nextLabel = colIdx < columns.length - 1 ? columns[colIdx + 1].label : ''

        return (
          <section
            key={col.status}
            data-testid={`kanban-col-${col.status}`}
            className="flex min-h-[320px] flex-col rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-3"
          >
            <header className="mb-3 flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col.dot }} />
                <h3 className="text-xs font-semibold text-[var(--ink)]">{col.label}</h3>
              </div>
              <span
                data-testid={`kanban-count-${col.status}`}
                className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[var(--ink-2)]"
              >
                {colTasks.length}
              </span>
            </header>

            {!readOnly && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void submitQuickAdd(col.status)
                }}
                className="mb-3 flex items-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5"
              >
                <input
                  type="text"
                  data-testid={`kanban-quick-add-${col.status}`}
                  value={drafts[col.status]}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [col.status]: e.target.value }))
                  }
                  placeholder={m20t('tasks.kanbanQuickAddPlaceholder', { column: col.label })}
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid={`kanban-quick-submit-${col.status}`}
                  disabled={!drafts[col.status].trim() || submitting === col.status}
                  aria-label={t('tasks.newTask')}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-35 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>
            )}

            <div className="flex flex-1 flex-col gap-2">
              {colTasks.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)]/50 p-4 text-center text-[11px] text-[var(--ink-3)]">
                  {m20t('tasks.kanbanEmpty')}
                </div>
              ) : (
                colTasks.map((task) => {
                  const topic = task.topic_id ? topicLookup.get(task.topic_id) : undefined
                  const isRunning = runningTaskId === task.id
                  return (
                    <article
                      key={task.id}
                      data-testid={`kanban-card-${task.id}`}
                      className="group rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3 transition-colors hover:border-[var(--line-strong)]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectTask(task)}
                        className="block w-full text-left cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`text-xs font-semibold leading-snug ${
                              task.status === 'done'
                                ? 'text-[var(--ink-3)] line-through'
                                : 'text-[var(--ink)]'
                            }`}
                          >
                            {task.title}
                          </span>
                          <Badge tone={taskPriorityTone(task.priority)} className="shrink-0 text-[9.5px]">
                            {task.priority.toUpperCase()}
                          </Badge>
                        </div>

                        {(topic || task.due_at) && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--ink-3)]">
                            {topic && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]">
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: topic.color || 'var(--signal)' }}
                                />
                                {topic.name}
                              </span>
                            )}
                            {task.due_at && (
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                <Calendar className="h-3 w-3" />
                                {task.due_at.slice(0, 10)}
                              </span>
                            )}
                          </div>
                        )}
                      </button>

                      {!readOnly && (
                        <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-[var(--line)] pt-2">
                          <div className="flex items-center gap-1">
                            {prevStatus && (
                              <button
                                type="button"
                                data-testid={`kanban-move-${task.id}-${prevStatus}`}
                                title={m20t('tasks.kanbanMoveTo', { status: prevLabel })}
                                aria-label={m20t('tasks.kanbanMoveTo', { status: prevLabel })}
                                onClick={() => onMoveStatus(task, prevStatus)}
                                className="inline-flex h-6 items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                <ArrowLeft className="h-3 w-3" />
                                <span>{prevLabel}</span>
                              </button>
                            )}
                            {nextStatus && (
                              <button
                                type="button"
                                data-testid={`kanban-move-${task.id}-${nextStatus}`}
                                title={m20t('tasks.kanbanMoveTo', { status: nextLabel })}
                                aria-label={m20t('tasks.kanbanMoveTo', { status: nextLabel })}
                                onClick={() => onMoveStatus(task, nextStatus)}
                                className="inline-flex h-6 items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                <span>{nextLabel}</span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={isRunning}
                            title={st('canvas.dispatchAgent')}
                            aria-label={st('canvas.dispatchAgent')}
                            onClick={() => onStageDispatch(task)}
                            className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] disabled:opacity-40 cursor-pointer"
                          >
                            <Bot className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </article>
                  )
                })
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
