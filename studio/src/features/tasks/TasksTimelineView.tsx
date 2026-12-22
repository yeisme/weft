import { useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ListChecks, Plus } from 'lucide-react'
import type {
  CreateTaskRequest,
  TaskDTO,
  TaskPriority,
  UpdateTaskRequest,
} from '../../api/endpoints/tasks'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { TASK_PRIORITIES } from './taskHelpers'
import {
  classifyTimelineBucket,
  computeBucketIso,
  formatTodayBadge,
  readDraggedTaskId,
  TIMELINE_QUICK_BUCKETS,
  TIMELINE_QUICK_CHIP_LABELS as QUICK_CHIP_LABELS,
  TIMELINE_SECTION_META as SECTION_META,
  TIMELINE_SECTIONS,
  type TimelineDropBucket,
  type TimelineSectionKey,
} from './taskTimelineHelpers'
import { TasksTimelineRow } from './TasksTimelineRow'

export interface TasksTimelineViewProps {
  tasks: readonly TaskDTO[]
  topicLookup: Map<string, { name: string; color?: string }>
  readOnly: boolean
  runningTaskId: string | null
  onSelectTask: (task: TaskDTO) => void
  onToggleDone: (task: TaskDTO) => void
  onPatchTask: (task: TaskDTO, patch: UpdateTaskRequest) => void
  onStageDispatch: (task: TaskDTO) => void
  onCreateTask: (payload: CreateTaskRequest) => Promise<void>
  onSwitchChecklist?: () => void
}

export function TasksTimelineView({
  tasks,
  topicLookup,
  readOnly,
  runningTaskId,
  onSelectTask,
  onToggleDone,
  onPatchTask,
  onStageDispatch,
  onCreateTask,
  onSwitchChecklist,
}: TasksTimelineViewProps) {
  const { locale } = useI18n()
  const { st } = useM13SpatialT()
  const isZh = locale === 'zh-CN'
  const quickInputRef = useRef<HTMLInputElement>(null)

  const [quickTitle, setQuickTitle] = useState('')
  const [quickBucket, setQuickBucket] = useState<TimelineDropBucket>('today')
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('p2')
  const [submitting, setSubmitting] = useState(false)
  const [completedOpen, setCompletedOpen] = useState(false)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverBucket, setDragOverBucket] = useState<TimelineDropBucket | null>(null)

  const todayBadge = useMemo(() => formatTodayBadge(locale), [locale])

  const { grouped, completed } = useMemo(() => {
    const map: Record<TimelineSectionKey, TaskDTO[]> = {
      overdue: [],
      today: [],
      tomorrow: [],
      week: [],
      upcoming: [],
      unscheduled: [],
    }
    const done: TaskDTO[] = []
    for (const task of tasks) {
      if (task.status === 'done') done.push(task)
      else map[classifyTimelineBucket(task.due_at)].push(task)
    }
    return { grouped: map, completed: done }
  }, [tasks])

  const submitQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    const title = quickTitle.trim()
    if (!title || readOnly || submitting) return
    setSubmitting(true)
    try {
      const dueIso = computeBucketIso(quickBucket)
      await onCreateTask({
        title,
        status: 'todo',
        priority: quickPriority,
        due_at: dueIso || undefined,
        assignee_kind: 'user',
      })
      setQuickTitle('')
    } catch {
      // The page reports the error. Keep the draft for retry.
    } finally {
      setSubmitting(false)
    }
  }

  const handleDropOnBucket = (bucket: TimelineDropBucket, e: React.DragEvent) => {
    e.preventDefault()
    const taskId = readDraggedTaskId(e.dataTransfer, draggingId)
    setDraggingId(null)
    setDragOverBucket(null)
    if (readOnly || !taskId) return
    const task = tasks.find((item) => item.id === taskId)
    if (!task) return
    onPatchTask(task, {
      due_at: computeBucketIso(bucket),
    })
  }

  const clearDrag = () => {
    setDraggingId(null)
    setDragOverBucket(null)
  }

  const renderRow = (task: TaskDTO, isDone: boolean) => (
    <TasksTimelineRow
      key={task.id}
      task={task}
      isDone={isDone}
      topic={task.topic_id ? topicLookup.get(task.topic_id) : undefined}
      readOnly={readOnly}
      isRunning={runningTaskId === task.id}
      isDragging={draggingId === task.id}
      onSelectTask={onSelectTask}
      onToggleDone={onToggleDone}
      onPatchTask={onPatchTask}
      onStageDispatch={onStageDispatch}
      onDragStartTask={setDraggingId}
      onDragEndTask={clearDrag}
    />
  )

  const visibleSections = TIMELINE_SECTIONS.filter(
    (key) => key !== 'overdue' || grouped.overdue.length > 0,
  )

  return (
    <div data-testid="tasks-timeline-view" className="mx-auto max-w-4xl space-y-3">
      {!readOnly && (
        <form
          onSubmit={(e) => void submitQuickAdd(e)}
          className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 shadow-2xs focus-within:border-[var(--line-strong)]"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 shrink-0 text-[var(--signal)]" />
            <input
              ref={quickInputRef}
              type="text"
              data-testid="timeline-quick-add-input"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={
                isZh
                  ? `添加到「${QUICK_CHIP_LABELS[quickBucket].zh}」，按 Enter 立即排期…`
                  : `Add task to ${QUICK_CHIP_LABELS[quickBucket].en}, press Enter…`
              }
              className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
            />
            <button
              type="submit"
              data-testid="timeline-quick-add-submit"
              disabled={!quickTitle.trim() || submitting}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[8px] bg-[var(--accent)] px-2.5 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-35 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>{isZh ? '添加' : 'Add'}</span>
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
            <div className="flex flex-wrap items-center gap-1">
              {TIMELINE_QUICK_BUCKETS.map((bucket) => {
                const active = quickBucket === bucket
                return (
                  <button
                    key={bucket}
                    type="button"
                    data-testid={`timeline-quick-date-${bucket}`}
                    aria-pressed={active}
                    onClick={() => setQuickBucket(bucket)}
                    className={`h-6 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
                        : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {isZh ? QUICK_CHIP_LABELS[bucket].zh : QUICK_CHIP_LABELS[bucket].en}
                  </button>
                )
              })}
            </div>

            <div className="flex items-center gap-1">
              {TASK_PRIORITIES.map((prio) => (
                <button
                  key={prio}
                  type="button"
                  data-testid={`timeline-quick-priority-${prio}`}
                  aria-pressed={quickPriority === prio}
                  onClick={() => setQuickPriority(prio)}
                  className={`h-6 rounded-[6px] px-1.5 font-mono text-[10px] font-semibold uppercase transition-colors cursor-pointer ${
                    quickPriority === prio
                      ? 'bg-[var(--bg-well)] text-[var(--ink)] ring-1 ring-[var(--line-strong)]'
                      : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                  }`}
                >
                  {prio}
                </button>
              ))}
              {onSwitchChecklist && (
                <button
                  type="button"
                  data-testid="tasks-view-checklist"
                  onClick={onSwitchChecklist}
                  title={st('canvas.viewChecklist')}
                  className="ml-1 inline-flex h-6 items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-[10.5px] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <ListChecks className="h-3 w-3" />
                  <span>{st('canvas.viewChecklist')}</span>
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      {visibleSections.map((key) => {
        const meta = SECTION_META[key]
        const bucketTasks = grouped[key]
        const isDropTarget = meta.droppable && dragOverBucket === key

        return (
          <section
            key={key}
            data-testid={`timeline-section-${key}`}
            data-drag-over={isDropTarget ? 'true' : undefined}
            onDragOver={(e) => {
              if (!meta.droppable || readOnly) return
              e.preventDefault()
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
              setDragOverBucket(key as TimelineDropBucket)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDragOverBucket((prev) => (prev === key ? null : prev))
              }
            }}
            onDrop={(e) => meta.droppable && handleDropOnBucket(key as TimelineDropBucket, e)}
            className={`overflow-hidden rounded-[14px] border transition-[background-color,border-color,box-shadow] duration-150 ${
              isDropTarget
                ? 'border-[var(--signal)] bg-[var(--signal-bg)]/30 ring-2 ring-[var(--signal)]'
                : 'border-[var(--line)] bg-[var(--bg-surface)]'
            }`}
          >
            <header className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-3.5 py-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.dot }} />
                <h3 className="text-xs font-semibold text-[var(--ink)]">
                  {isZh ? meta.zh : meta.en}
                </h3>
                {key === 'today' && (
                  <span className="rounded-full bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)]">
                    {todayBadge}
                  </span>
                )}
                <span
                  data-testid={`timeline-count-${key}`}
                  className="rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[var(--ink-2)]"
                >
                  {bucketTasks.length}
                </span>
              </div>

              {!readOnly && meta.droppable && (
                <button
                  type="button"
                  data-testid={`timeline-section-add-${key}`}
                  onClick={() => {
                    setQuickBucket(key as TimelineDropBucket)
                    quickInputRef.current?.focus()
                  }}
                  className="inline-flex h-6 items-center gap-1 rounded-[7px] px-2 text-[11px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>{isZh ? '添加到此日期' : 'Add here'}</span>
                </button>
              )}
            </header>

            {bucketTasks.length === 0 ? (
              <div className="px-3.5 py-2.5 text-[11px] text-[var(--ink-3)]">
                {isDropTarget
                  ? isZh
                    ? '松开即可改期至此分组'
                    : 'Drop to reschedule here'
                  : isZh
                    ? '暂无排期任务，可拖拽任务卡片到此改期'
                    : 'No tasks scheduled — drag a task here to reschedule'}
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {bucketTasks.map((task) => renderRow(task, false))}
              </div>
            )}
          </section>
        )
      })}

      <section
        data-testid="timeline-section-completed"
        className="overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]"
      >
        <button
          type="button"
          data-testid="timeline-completed-toggle"
          aria-expanded={completedOpen}
          onClick={() => setCompletedOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <div className="flex items-center gap-2">
            {completedOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-3)]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[var(--ink-3)]" />
            )}
            <span className="h-2 w-2 rounded-full bg-[var(--ok)]" />
            <span className="text-xs font-semibold text-[var(--ink-2)]">
              {isZh ? '已完成' : 'Completed'}
            </span>
            <span
              data-testid="timeline-count-completed"
              className="rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[var(--ink-2)]"
            >
              {completed.length}
            </span>
          </div>
        </button>

        {completedOpen && completed.length > 0 && (
          <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
            {completed.map((task) => renderRow(task, true))}
          </div>
        )}
      </section>
    </div>
  )
}
