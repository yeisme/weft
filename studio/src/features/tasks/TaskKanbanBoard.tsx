import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { TaskDTO, TaskStatus } from '../../api/endpoints/tasks'
import { useI18n } from '../../i18n'
import { TaskCard } from './TaskCard'
import { TASK_STATUSES, taskStatusLabelKey } from './taskHelpers'

export interface TaskKanbanBoardProps {
  tasks: readonly TaskDTO[]
  topicLookup: Map<string, { name: string; color?: string }>
  moduleLookup: Map<string, { name: string; topicId: string }>
  readOnly: boolean
  runningTaskId: string | null
  onSelectTask: (task: TaskDTO) => void
  onCreateInStatus: (status: TaskStatus) => void
  onMoveStatus: (task: TaskDTO, nextStatus: TaskStatus) => void
  onToggleDone: (task: TaskDTO) => void
  onRunAgent: (task: TaskDTO) => void
}

const COLUMN_DOT_VAR: Record<TaskStatus, string> = {
  todo: 'var(--ink-3)',
  in_progress: 'var(--signal)',
  review: 'var(--star)',
  done: 'var(--ok)',
}

export function TaskKanbanBoard({
  tasks,
  topicLookup,
  moduleLookup,
  readOnly,
  runningTaskId,
  onSelectTask,
  onCreateInStatus,
  onMoveStatus,
  onToggleDone,
  onRunAgent,
}: TaskKanbanBoardProps) {
  const { t } = useI18n()
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null)

  const byStatus = new Map<TaskStatus, TaskDTO[]>()
  for (const s of TASK_STATUSES) byStatus.set(s, [])
  for (const task of tasks) {
    const bucket = byStatus.get(task.status) ?? byStatus.get('todo')!
    bucket.push(task)
  }

  return (
    <div
      data-testid="tasks-kanban-board"
      className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4"
    >
      {TASK_STATUSES.map((status) => {
        const colTasks = byStatus.get(status) ?? []
        const isOver = dragOverCol === status
        return (
          <section
            key={status}
            data-testid={`kanban-col-${status}`}
            onDragOver={(e) => {
              if (readOnly) return
              if (
                e.dataTransfer.types.includes('application/x-weft-task-id') ||
                e.dataTransfer.types.includes('text/plain')
              ) {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dragOverCol !== status) setDragOverCol(status)
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDragOverCol((cur) => (cur === status ? null : cur))
              }
            }}
            onDrop={(e) => {
              e.preventDefault()
              setDragOverCol(null)
              if (readOnly) return
              const taskId =
                e.dataTransfer.getData('application/x-weft-task-id') ||
                e.dataTransfer.getData('text/plain')
              if (!taskId) return
              const dragged = tasks.find((item) => item.id === taskId)
              if (dragged && dragged.status !== status) {
                onMoveStatus(dragged, status)
              }
            }}
            className={`flex min-h-[280px] flex-col rounded-[16px] border p-3 transition-colors ${
              isOver
                ? 'border-[var(--signal)] bg-[var(--signal-bg)]'
                : 'border-[var(--line)] bg-[var(--bg-rail)]/65'
            }`}
          >
            {/* Column Header */}
            <header className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-[7px] w-[7px] shrink-0 rounded-full"
                  style={{ backgroundColor: COLUMN_DOT_VAR[status] }}
                />
                <h2 className="truncate text-xs font-semibold tracking-tight text-[var(--ink)]">
                  {t(taskStatusLabelKey(status))}
                </h2>
                <span className="rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                  {colTasks.length}
                </span>
              </div>

              {!readOnly && (
                <button
                  type="button"
                  data-testid={`kanban-add-${status}`}
                  title={t('tasks.newTask')}
                  aria-label={`${t('tasks.newTask')} · ${t(taskStatusLabelKey(status))}`}
                  onClick={() => onCreateInStatus(status)}
                  className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </header>

            {/* Column Cards */}
            <div className="flex flex-1 flex-col gap-2.5">
              {colTasks.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-[12px] border border-dashed border-[var(--line)] px-3 py-8 text-center text-[11px] text-[var(--ink-3)]">
                  {t('tasks.emptyColumn')}
                </div>
              ) : (
                colTasks.map((task) => {
                  const topic = task.topic_id ? topicLookup.get(task.topic_id) : undefined
                  const mod = task.module_id ? moduleLookup.get(task.module_id) : undefined
                  return (
                    <TaskCard
                      key={task.id}
                      task={task}
                      topicName={topic?.name}
                      topicColor={topic?.color}
                      moduleName={mod?.name}
                      readOnly={readOnly}
                      runningAgent={runningTaskId === task.id}
                      onOpen={() => onSelectTask(task)}
                      onToggleDone={() => onToggleDone(task)}
                      onRunAgent={() => onRunAgent(task)}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('application/x-weft-task-id', task.id)
                        e.dataTransfer.setData('text/plain', task.id)
                      }}
                    />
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
