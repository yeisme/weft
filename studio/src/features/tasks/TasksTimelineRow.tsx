import { Bot, Calendar, Check, GripVertical } from 'lucide-react'
import type { TaskDTO, UpdateTaskRequest } from '../../api/endpoints/tasks'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import {
  formatShortDueDate,
  taskPriorityTone,
  taskStatusLabelKey,
  taskStatusTone,
} from './taskHelpers'
import {
  classifyTimelineBucket,
  computeBucketIso,
  computePostponeOneDayIso,
  writeDraggedTaskId,
} from './taskTimelineHelpers'

export interface TasksTimelineRowProps {
  task: TaskDTO
  isDone: boolean
  topic?: { name: string; color?: string }
  readOnly: boolean
  isRunning: boolean
  isDragging: boolean
  onSelectTask: (task: TaskDTO) => void
  onToggleDone: (task: TaskDTO) => void
  onPatchTask: (task: TaskDTO, patch: UpdateTaskRequest) => void
  onStageDispatch: (task: TaskDTO) => void
  onDragStartTask: (taskId: string) => void
  onDragEndTask: () => void
}

export function TasksTimelineRow({
  task,
  isDone,
  topic,
  readOnly,
  isRunning,
  isDragging,
  onSelectTask,
  onToggleDone,
  onPatchTask,
  onStageDispatch,
  onDragStartTask,
  onDragEndTask,
}: TasksTimelineRowProps) {
  const { locale, t } = useI18n()
  const { st } = useM13SpatialT()
  const isZh = locale === 'zh-CN'
  const dueLabel = formatShortDueDate(task.due_at)
  const isOverdue = !isDone && classifyTimelineBucket(task.due_at) === 'overdue'

  return (
    <div
      data-testid={`timeline-task-${task.id}`}
      draggable={!readOnly}
      onDragStart={(e) => {
        if (readOnly) return
        writeDraggedTaskId(e.dataTransfer, task.id)
        onDragStartTask(task.id)
      }}
      onDragEnd={onDragEndTask}
      className={`@container group flex items-center gap-2.5 px-3.5 py-2 transition-[transform,opacity,background-color] duration-150 ${
        isDragging
          ? 'opacity-50'
          : 'hover:bg-[var(--bg-hover)]'
      }`}
    >
      {!readOnly && (
        <GripVertical
          aria-hidden="true"
          className="hidden h-3.5 w-3.5 shrink-0 cursor-grab md:block text-[var(--ink-3)] opacity-0 transition-opacity group-hover:opacity-75 active:cursor-grabbing"
        />
      )}

      <button
        type="button"
        disabled={readOnly}
        data-testid={`timeline-check-${task.id}`}
        aria-label={isDone ? (isZh ? '标记未完成' : 'Mark incomplete') : (isZh ? '标记完成' : 'Complete task')}
        onClick={() => onToggleDone(task)}
        className="flex shrink-0 cursor-pointer items-center justify-center rounded-full disabled:opacity-45"
      >
        <span className={`flex h-[18px] w-[18px] items-center justify-center rounded-full border-[1.5px] transition-colors ${
          isDone
            ? 'border-[var(--ok)] bg-[var(--ok)] text-white'
            : 'border-[var(--line-control)] bg-[var(--bg-canvas)] text-transparent hover:border-[var(--signal)] hover:text-[var(--signal)]/50'
        }`}>
          <Check className="h-2.5 w-2.5 stroke-[2.75]" />
        </span>
      </button>

      <button
        type="button"
        data-testid={`timeline-open-${task.id}`}
        onClick={() => onSelectTask(task)}
        className="min-w-0 flex-1 text-left cursor-pointer"
      >
        <span
          className={`block truncate text-[13px] font-medium leading-snug ${
            isDone ? 'text-[var(--ink-3)] line-through' : 'text-[var(--ink)]'
          }`}
        >
          {task.title}
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
        {!isDone && task.status !== 'todo' && (
          <Badge tone={taskStatusTone(task.status)} className="hidden text-[9.5px] sm:inline-flex">
            {t(taskStatusLabelKey(task.status))}
          </Badge>
        )}
        <Badge tone={taskPriorityTone(task.priority)} className="text-[9.5px]">
          {task.priority.toUpperCase()}
        </Badge>
        {topic && (
          <span className="hidden items-center gap-1 text-[10.5px] text-[var(--ink-2)] md:inline-flex">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: topic.color || 'var(--signal)' }}
            />
            <span className="max-w-[96px] truncate">{topic.name}</span>
          </span>
        )}
        {dueLabel && (
          <span
            className={`hidden items-center gap-1 font-mono text-[10px] tabular-nums sm:inline-flex ${
              isOverdue ? 'text-[var(--danger)]' : 'text-[var(--ink-3)]'
            }`}
          >
            <Calendar className="h-2.5 w-2.5" />
            {dueLabel}
          </span>
        )}
      </div>

      {!readOnly && !isDone && (
        <div className="hidden items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 @min-[600px]:flex">
          <button
            type="button"
            data-testid={`timeline-reschedule-${task.id}-today`}
            onClick={() => onPatchTask(task, { due_at: computeBucketIso('today') })}
            className="h-6 rounded-[var(--radius-chip)] bg-[var(--bg-well)] px-1.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
          >
            {isZh ? '今天' : 'Today'}
          </button>
          <button
            type="button"
            data-testid={`timeline-reschedule-${task.id}-tomorrow`}
            onClick={() => onPatchTask(task, { due_at: computeBucketIso('tomorrow') })}
            className="h-6 rounded-[var(--radius-chip)] bg-[var(--bg-well)] px-1.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
          >
            {isZh ? '明天' : 'Tmrw'}
          </button>
          <button
            type="button"
            data-testid={`timeline-reschedule-${task.id}-plus1`}
            onClick={() => onPatchTask(task, { due_at: computePostponeOneDayIso(task.due_at) })}
            className="h-6 rounded-[var(--radius-chip)] bg-[var(--bg-well)] px-1.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
          >
            {isZh ? '顺延+1天' : '+1d'}
          </button>
        </div>
      )}

      {!readOnly && (
        <button
          type="button"
          disabled={isRunning}
          data-testid={`timeline-agent-${task.id}`}
          title={st('canvas.dispatchAgent')}
          aria-label={st('canvas.dispatchAgent')}
          onClick={() => onStageDispatch(task)}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[var(--ink-3)] hover:bg-[var(--bg-well)] hover:text-[var(--signal)] disabled:opacity-40 cursor-pointer"
        >
          <Bot className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}
