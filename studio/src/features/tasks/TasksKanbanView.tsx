import { useIsMobile } from '../../app/useIsMobile'
import { Spotlight } from '../../components/ui/Spotlight'
import { CardTools, ColumnTools, columnLayout, dropAnchor } from './TaskBoardControls'
import type { TaskBoard } from './useTaskBoard'
import { useState } from 'react'
import { ArrowLeft, ArrowRight, Bot, Calendar, GripVertical, Plus } from 'lucide-react'
import type { TaskDTO, TaskStatus } from '../../api/endpoints/tasks'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { TASK_STATUSES, taskPriorityTone } from './taskHelpers'
import { readDraggedTaskId, writeDraggedTaskId } from './taskTimelineHelpers'

export interface TasksKanbanViewProps {
  board?: TaskBoard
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
  board,
  tasks,
  topicLookup,
  readOnly,
  runningTaskId,
  onSelectTask,
  onMoveStatus,
  onStageDispatch,
  onQuickAddTask,
}: TasksKanbanViewProps) {
  const { locale, t } = useI18n()
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const isZh = locale === 'zh-CN'
  const mobile = useIsMobile()
  const [focus, setFocus] = useState<TaskStatus | null>(null)
  const active = focus ?? TASK_STATUSES.find(status => tasks.some(task => task.status === status)) ?? 'todo'
  const [drafts, setDrafts] = useState<Record<TaskStatus, string>>({
    todo: '',
    in_progress: '',
    review: '',
    done: '',
  })
  const [submitting, setSubmitting] = useState<TaskStatus | null>(null)
  const [anchor, setAnchor] = useState<string>()
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null)

  const columns: Array<{ status: TaskStatus; label: string; dot: string }> = [
    { status: 'todo', label: m20t('tasks.kanbanTodo'), dot: 'var(--ink-3)' },
    { status: 'in_progress', label: m20t('tasks.kanbanInProgress'), dot: 'var(--signal)' },
    { status: 'review', label: t('tasks.statusReview'), dot: 'var(--star)' },
    { status: 'done', label: m20t('tasks.kanbanDone'), dot: 'var(--ok)' },
  ]

  const submitQuickAdd = async (status: TaskStatus) => {
    const title = drafts[status].trim()
    if (!title || readOnly || submitting) return
    setSubmitting(status)
    try {
      await onQuickAddTask(title, status)
      setDrafts((prev) => ({ ...prev, [status]: '' }))
    } catch {
      // Creation reports its error centrally. Keep the draft for retry.
    } finally {
      setSubmitting(null)
    }
  }

  const handleDropOnColumn = (targetStatus: TaskStatus, e: React.DragEvent) => {
    e.preventDefault()
    const taskId = readDraggedTaskId(e.dataTransfer, draggingId)
    setDraggingId(null)
    setDragOverCol(null)
    if (readOnly || !taskId) return
    const task = tasks.find((item) => item.id === taskId)
    if (!task) return
    if (board?.prefs.manual) {
      board.move(task, task.status === targetStatus ? {} : { status: targetStatus }, dropAnchor(e))
      return
    }
    if (task.status === targetStatus) return
    onMoveStatus(task, targetStatus)
  }

  return (
    <>
    {mobile && (
      <div className="mb-2 grid grid-cols-4 gap-1" role="group" aria-label={m20t('tasks.kanbanAria')}>
        {columns.map(({status, label, dot}) => (
          <button type="button" key={status} data-testid={`kanban-focus-${status}`}
            aria-pressed={active === status} onClick={() => setFocus(status)}
            className="flex min-h-11 min-w-0 flex-col items-center justify-center rounded-lg border border-transparent text-[11px] text-[var(--ink-2)] aria-pressed:border-[var(--line)] aria-pressed:bg-[var(--bg-surface)] aria-pressed:text-[var(--ink)]">
            <span className="max-w-full truncate">{label}</span>
            <span className="inline-flex items-center gap-1 text-xs tabular-nums">
              <span className="size-1.5 rounded-full" style={{ backgroundColor: dot }} />
              {tasks.filter(task => task.status === status).length}
            </span>
          </button>
        ))}
      </div>
    )}
    <div
      data-testid="tasks-kanban-board"
      aria-label={m20t('tasks.kanbanAria')}
      className={`grid items-start overflow-x-auto pb-2 ${board?.prefs.compact ? 'gap-1.5' : 'gap-3'}`}
      style={{ gridTemplateColumns: mobile ? 'minmax(0, 1fr)' : columnLayout(tasks, board?.prefs.expanded, dragOverCol).gridTemplateColumns }}
    >
      {columns.map((col, colIdx) => {
        if (mobile && col.status !== active) return null
        const colTasks = tasks.filter((item) => item.status === col.status)
        const prevStatus = colIdx > 0 ? columns[colIdx - 1].status : null
        const nextStatus = colIdx < columns.length - 1 ? columns[colIdx + 1].status : null
        const prevLabel = colIdx > 0 ? columns[colIdx - 1].label : ''
        const nextLabel = colIdx < columns.length - 1 ? columns[colIdx + 1].label : ''
        const isDropTarget = dragOverCol === col.status
        const slim = !mobile && tasks.length > 0 && !colTasks.length && !board?.prefs.expanded.includes(col.status) && !isDropTarget

        return (
          <section
            key={col.status}
            data-testid={`kanban-col-${col.status}`}
            data-drag-over={isDropTarget ? 'true' : undefined}
            onDragOver={(e) => {
              if (readOnly) return
              e.preventDefault()
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
              if (board?.prefs.manual) setAnchor(dropAnchor(e))
              setDragOverCol(col.status)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDragOverCol((prev) => (prev === col.status ? null : prev))
              }
            }}
            onDrop={(e) => handleDropOnColumn(col.status, e)}
            className={`at-task-tray flex min-w-0 flex-col rounded-[14px] border ${board?.prefs.compact ? 'p-1.5' : 'p-2.5'}  ${
              isDropTarget
                ? 'border-[var(--signal)] bg-[var(--signal-bg)]/30 ring-2 ring-[var(--signal)]'
                : 'border-[var(--line)] bg-[var(--bg-surface)]'
            }`}
          >
            <header className={mobile && !board?.prefs.limits[col.status] ? 'sr-only' : 'mb-2 flex flex-wrap items-center justify-between gap-1 text-[10px]'}>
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
              {board && <ColumnTools board={board} status={col.status} empty={!mobile && !colTasks.length}/>}
            </header>

            {!readOnly && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void submitQuickAdd(col.status)
                }}
                className={`flex items-center gap-1.5 rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-1 focus-within:border-[var(--line-strong)] ${slim ? '' : 'mb-2'}`}
              >
                <input
                  type="text"
                  data-testid={`kanban-quick-add-${col.status}`}
                  value={drafts[col.status]}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [col.status]: e.target.value }))
                  }
                  aria-label={m20t('tasks.kanbanQuickAddPlaceholder', { column: col.label })}
                  placeholder={slim ? (isZh ? '新建…' : 'Add…') : m20t('tasks.kanbanQuickAddPlaceholder', { column: col.label })}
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
              {slim && !readOnly ? null : colTasks.length === 0 ? (
                <div
                  className={`flex min-h-16 flex-1 items-center justify-center rounded-[12px] border p-2 text-center text-[11px] transition-colors ${
                    isDropTarget
                      ? 'border-[var(--signal)]/50 bg-[var(--signal-bg)]/20 text-[var(--signal)]'
                      : 'border-[var(--line)] bg-[var(--bg-canvas)]/50 text-[var(--ink-3)]'
                  }`}
                >
                  {isDropTarget
                    ? isZh
                      ? `松开移至「${col.label}」`
                      : `Drop to move to ${col.label}`
                    : m20t('tasks.kanbanEmpty')}
                </div>
              ) : (
                colTasks.map((task) => {
                  const topic = task.topic_id ? topicLookup.get(task.topic_id) : undefined
                  const isRunning = runningTaskId === task.id
                  const isDragging = draggingId === task.id
                  return (
                    <article
                      key={task.id}
                      data-testid={`kanban-card-${task.id}`}
                      data-task-anchor={task.id}
                      data-dragging={isDragging ? 'true' : undefined}
                      style={isDropTarget && anchor === task.id && !isDragging ? { boxShadow: '0 -3px 0 var(--signal)' } : undefined}
                      draggable={!readOnly && !board?.busy}
                      onDragStart={(e) => {
                        if (readOnly) return
                        writeDraggedTaskId(e.dataTransfer, task.id)
                        setDraggingId(task.id)
                      }}
                      onDragEnd={() => {
                        setDraggingId(null)
                        setDragOverCol(null)
                      }}
                      className={`at-task-card at-paper weft-card-interactive group rounded-[12px] border bg-[var(--bg-canvas)] ${board?.prefs.compact ? 'p-1.5' : 'p-3'} transition-[transform,opacity] duration-200 ease-[var(--ease-spring)] ${
                        !readOnly ? 'cursor-grab active:cursor-grabbing' : ''
                      } ${
                        isDragging
                          ? 'scale-[0.98] border-[var(--signal)] opacity-50 shadow-[var(--shadow-float)]'
                          : 'border-[var(--line)] hover:border-[var(--line-strong)]'
                      }`}
                    >
                      <Spotlight />
                      {!readOnly && board && <CardTools board={board} task={task} items={colTasks}/>}
                      <button
                        type="button"
                        onClick={() => onSelectTask(task)}
                        className="block w-full text-left cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="flex min-w-0 items-start gap-1">
                            {!readOnly && (
                              <GripVertical
                                aria-hidden="true"
                                className="mt-0.5 h-3 w-3 shrink-0 text-[var(--ink-3)] opacity-0 transition-opacity group-hover:opacity-70"
                              />
                            )}
                            <span
                              className={`min-w-0 wrap-anywhere text-xs font-semibold leading-snug ${
                                task.status === 'done'
                                  ? 'text-[var(--ink-3)] line-through'
                                  : 'text-[var(--ink)]'
                              }`}
                            >
                              {task.title}
                            </span>
                          </div>
                          <Badge tone={taskPriorityTone(task.priority)} className="weft-depth shrink-0 text-[9.5px]">
                            {task.priority.toUpperCase()}
                          </Badge>
                        </div>

                        {(topic || task.due_at) && (
                          <div className="at-task-meta mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--ink-3)]">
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
                        <div className={`flex flex-wrap items-center justify-between gap-1 ${board?.prefs.compact ? 'mt-1' : 'mt-2.5 border-t border-[var(--line)] pt-2'}`}>
                          <div className="flex flex-wrap items-center gap-1">
                            {prevStatus && (
                              <button
                                type="button"
                                data-testid={`kanban-move-${task.id}-${prevStatus}`}
                                title={m20t('tasks.kanbanMoveTo', { status: prevLabel })}
                                aria-label={m20t('tasks.kanbanMoveTo', { status: prevLabel })}
                                onClick={() => board?.prefs.manual ? board.move(task, { status: prevStatus }) : onMoveStatus(task, prevStatus)}
                                className="inline-flex h-6 items-center gap-0.5 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                <ArrowLeft className="h-3 w-3" />
                                {(mobile || !board?.prefs.compact) && <span>{prevLabel}</span>}
                              </button>
                            )}
                            {nextStatus && (
                              <button
                                type="button"
                                data-testid={`kanban-move-${task.id}-${nextStatus}`}
                                title={m20t('tasks.kanbanMoveTo', { status: nextLabel })}
                                aria-label={m20t('tasks.kanbanMoveTo', { status: nextLabel })}
                                onClick={() => board?.prefs.manual ? board.move(task, { status: nextStatus }) : onMoveStatus(task, nextStatus)}
                                className="inline-flex h-6 items-center gap-0.5 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                {(mobile || !board?.prefs.compact) && <span>{nextLabel}</span>}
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
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] disabled:opacity-40 cursor-pointer"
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
    </>
  )
}
