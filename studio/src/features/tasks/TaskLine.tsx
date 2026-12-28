import { Bot, Check, Ellipsis } from 'lucide-react'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { pressTask, under, type TaskActs } from './taskActs'
import { TaskFacts, type TaskFact } from './TaskFacts'
import { writeDraggedTaskId } from './taskTimelineHelpers'

const ALL: readonly TaskFact[] = ['priority', 'state', 'who', 'topic', 'due']

/** Done or not. */
export function TaskTick({ task, readOnly, onToggle }: { task: TaskDTO; readOnly: boolean; onToggle: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const done = task.status === 'done'
  return (
    <button type="button" className="weft-tick" data-testid={`task-tick-${task.id}`} disabled={readOnly} aria-pressed={done}
      aria-label={`${done ? (zh ? '改回待办' : 'Not done') : zh ? '标记完成' : 'Mark as done'} · ${task.title}`} onClick={onToggle}><Check size={11} strokeWidth={3} /></button>
  )
}

/** A task as one line, wherever tasks stand in a list. */
export function TaskLine({ task, show = ALL, dragging = false, onHold, ...acts }: {
  task: TaskDTO
  show?: readonly TaskFact[]
  dragging?: boolean
  /** It was picked up, or let go of again. */
  onHold?: (id: string | null) => void
} & TaskActs) {
  const zh = useI18n().locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const { readOnly, onMenu } = acts
  return (
    <div className="weft-line weft-task-line" data-testid={`task-${task.id}`} data-task-anchor={task.id} data-dragging={dragging || undefined} data-chosen={acts.chosen?.includes(task.id) || undefined}
      draggable={!readOnly && Boolean(onHold)}
      onDragStart={(e) => { writeDraggedTaskId(e.dataTransfer, task.id); onHold?.(task.id) }} onDragEnd={() => onHold?.(null)}
      onContextMenu={(e) => { if (onMenu) { e.preventDefault(); onMenu(task, { x: e.clientX, y: e.clientY }) } }}>
      <TaskTick task={task} readOnly={readOnly} onToggle={() => acts.onToggleDone(task)} />
      <button type="button" className="weft-line-name" data-stop="" data-testid={`task-open-${task.id}`} data-done={task.status === 'done' || undefined} onClick={(e) => pressTask(e, task, acts)}>{task.title}</button>
      <div className="weft-line-facts"><TaskFacts task={task} show={show} topicLookup={acts.topicLookup} /></div>
      {!readOnly && (
        <div className="weft-line-acts">
          <button type="button" className="weft-icon-btn" data-size="sm" data-testid={`task-run-${task.id}`} aria-label={`${st('canvas.dispatchAgent')} · ${task.title}`} title={st('canvas.dispatchAgent')} disabled={acts.runningTaskId === task.id} onClick={() => acts.onStageDispatch(task)}><Bot size={15} strokeWidth={1.8} /></button>
          {onMenu && <button type="button" className="weft-icon-btn" data-size="sm" data-testid={`task-more-${task.id}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${task.title}`} onClick={(e) => onMenu(task, under(e))}><Ellipsis size={15} /></button>}
        </div>
      )}
    </div>
  )
}
