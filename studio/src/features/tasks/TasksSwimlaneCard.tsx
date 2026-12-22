import { Spotlight } from '../../components/ui/Spotlight'
import { Bot, Calendar, GripVertical } from 'lucide-react'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { Badge } from '../../components/ui/Badge'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { formatShortDueDate, taskPriorityTone } from './taskHelpers'
import { writeDraggedTaskId } from './taskTimelineHelpers'

export interface TasksSwimlaneCardProps {
  task: TaskDTO
  groupBy: 'priority' | 'topic' | 'project' | 'assignee'
  compact?: boolean
  showInsertion?: boolean
  controls?: React.ReactNode
  topic?: { name: string; color?: string }
  readOnly: boolean
  isRunning: boolean
  isDragging: boolean
  onSelectTask: (task: TaskDTO) => void
  onStageDispatch: (task: TaskDTO) => void
  onDragStartTask: (taskId: string) => void
  onDragEndTask: () => void
}

export function TasksSwimlaneCard({
  task,
  groupBy,
  compact,
  showInsertion,
  controls,
  topic,
  readOnly,
  isRunning,
  isDragging,
  onSelectTask,
  onStageDispatch,
  onDragStartTask,
  onDragEndTask,
}: TasksSwimlaneCardProps) {
  const { st } = useM13SpatialT()
  const due = formatShortDueDate(task.due_at)

  return (
    <article
      data-testid={`swimlane-card-${task.id}`}
      data-task-anchor={task.id}
      data-dragging={isDragging ? 'true' : undefined}
      style={showInsertion ? { boxShadow: '0 -3px 0 var(--signal)' } : undefined}
      draggable={!readOnly}
      onDragStart={(e) => {
        if (readOnly) return
        writeDraggedTaskId(e.dataTransfer, task.id)
        onDragStartTask(task.id)
      }}
      onDragEnd={onDragEndTask}
      className={`at-task-card at-paper weft-card-interactive group rounded-[10px] border bg-[var(--bg-canvas)] ${compact ? 'p-1' : 'p-2'} transition-[transform,opacity] duration-200 ease-[var(--ease-spring)] ${
        !readOnly ? 'cursor-grab active:cursor-grabbing' : ''
      } ${
        isDragging
          ? 'scale-[0.98] border-[var(--signal)] opacity-50'
          : 'border-[var(--line)] hover:border-[var(--line-strong)]'
      }`}
    >
      <Spotlight />
      <div className="flex items-start gap-1">
        {!readOnly && (
          <GripVertical
            aria-hidden="true"
            className="mt-0.5 h-3 w-3 shrink-0 text-[var(--ink-3)] opacity-0 transition-opacity group-hover:opacity-70"
          />
        )}
        <button
          type="button"
          onClick={() => onSelectTask(task)}
          className="min-w-0 flex-1 text-left cursor-pointer"
        >
          <span
            className={`block wrap-anywhere text-[11.5px] font-medium leading-snug ${
              task.status === 'done'
                ? 'text-[var(--ink-3)] line-through'
                : 'text-[var(--ink)]'
            }`}
          >
            {task.title}
          </span>
        </button>
        {!readOnly && (
          <button
            type="button"
            disabled={isRunning}
            data-testid={`swimlane-agent-${task.id}`}
            title={st('canvas.dispatchAgent')}
            aria-label={st('canvas.dispatchAgent')}
            onClick={() => onStageDispatch(task)}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--ink-3)] opacity-0 transition-opacity focus-visible:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] group-hover:opacity-100 disabled:opacity-40 cursor-pointer"
          >
            <Bot className="h-3 w-3" />
          </button>
        )}
      </div>

      {(groupBy !== 'priority' || topic || due) && (
        <div className="at-task-meta mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
          {groupBy !== 'priority' && (
            <Badge tone={taskPriorityTone(task.priority)} className="weft-depth text-[9px]">
              {task.priority.toUpperCase()}
            </Badge>
          )}
          {groupBy !== 'topic' && topic && (
            <span className="inline-flex items-center gap-1 text-[var(--ink-2)]">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: topic.color || 'var(--signal)' }}
              />
              <span className="max-w-[84px] truncate">{topic.name}</span>
            </span>
          )}
          {due && (
            <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
              <Calendar className="h-2.5 w-2.5" />
              {due}
            </span>
          )}
        </div>
      )}
      {controls && <div className="flex items-center justify-between">{controls}</div>}
    </article>
  )
}
