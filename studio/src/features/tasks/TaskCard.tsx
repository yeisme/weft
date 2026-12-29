import type { ReactNode } from 'react'
import { Bot, Ellipsis } from 'lucide-react'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { pressTask, under, type TaskActs } from './taskActs'
import { TaskFacts, type TaskFact } from './TaskFacts'
import { writeDraggedTaskId } from './taskTimelineHelpers'

/** A task on a board: its name, and under it what is not as usual. */
export function TaskCard({ task, show, testId, compact = false, held = false, landing = false, busy = false, tools, more, onHold, ...acts }: {
  task: TaskDTO
  show: readonly TaskFact[]
  testId: string
  compact?: boolean
  held?: boolean
  /** What is being dragged lands in front of it. */
  landing?: boolean
  busy?: boolean
  tools?: ReactNode
  more?: readonly ContextMenuItem[]
  onHold: (id: string | null) => void
} & TaskActs) {
  const zh = useI18n().locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const { readOnly, onMenu } = acts
  return (
    <article className="weft-block weft-task-card" data-link="" data-testid={testId} data-task-anchor={task.id} data-compact={compact || undefined} data-dragging={held || undefined} data-landing={landing || undefined}
      data-chosen={acts.chosen?.includes(task.id) || undefined} draggable={!readOnly && !busy}
      onDragStart={(e) => { if (readOnly) return; writeDraggedTaskId(e.dataTransfer, task.id); onHold(task.id) }} onDragEnd={() => onHold(null)}
      onContextMenu={(e) => { if (onMenu) { e.preventDefault(); onMenu(task, { x: e.clientX, y: e.clientY }, more) } }}>
      <button type="button" className="weft-block-name" data-stop="" data-done={task.status === 'done' || undefined} onClick={(e) => pressTask(e, task, acts)}>{task.title}</button>
      <div className="weft-block-facts"><TaskFacts task={task} show={show} topicLookup={acts.topicLookup} /></div>
      {!readOnly && (
        <div className="weft-block-acts">
          {tools}
          <Tooltip label={st('canvas.dispatchAgent')}>
            <button type="button" className="weft-icon-btn" data-size="sm" aria-label={`${st('canvas.dispatchAgent')} · ${task.title}`} disabled={acts.runningTaskId === task.id} onClick={() => acts.onStageDispatch(task)}><Bot size={15} strokeWidth={1.8} /></button>
          </Tooltip>
          {onMenu && <Tooltip label={zh ? '更多' : 'More'}>
            <button type="button" className="weft-icon-btn" data-size="sm" data-testid={`task-more-${task.id}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${task.title}`} onClick={(e) => onMenu(task, under(e), more)}><Ellipsis size={15} /></button>
          </Tooltip>}
        </div>
      )}
    </article>
  )
}
