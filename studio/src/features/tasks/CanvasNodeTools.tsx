import type { SyntheticEvent } from 'react'
import { Bot, Ellipsis, GripVertical, Loader2 } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import type { CanvasNodeActs } from './canvasActs'
import { useCanvasCopyT } from './canvasCopy'
import { writeCanvasEntityDragPayload, type CanvasEntityPayload } from './canvasEntityPayload'

const stop = (e: SyntheticEvent) => e.stopPropagation()

/** What comes with the pointer at the corner of a card. Tab passes it by: the keys reach all of it through the menu. */
export function CanvasNodeTools({ node, title, task, running, payload, acts }: {
  node: CanvasNodeDTO
  title: string
  task?: TaskDTO
  running: boolean
  payload: CanvasEntityPayload
  acts: CanvasNodeActs
}) {
  const ct = useCanvasCopyT()
  const { st } = useM13SpatialT()
  return (
    <div className="weft-node-tools" onPointerDown={stop} onDoubleClick={stop}>
      <span role="button" tabIndex={-1} draggable className="weft-icon-btn" data-size="sm" aria-label={`${st('canvas.dragEntityAria')} · ${title}`} title={st('canvas.dragEntityAria')} data-testid={`canvas-node-drag-entity-${node.id}`} onClick={stop}
        onDragStart={(e) => { e.stopPropagation(); writeCanvasEntityDragPayload(e.dataTransfer, payload) }}><GripVertical size={15} strokeWidth={1.8} /></span>
      {task && (
        <button type="button" tabIndex={-1} className="weft-icon-btn" data-size="sm" aria-label={`${ct('handOver')} · ${title}`} title={ct('handOver')} data-testid={`canvas-node-run-agent-${node.id}`} disabled={running}
          onClick={(e) => { e.stopPropagation(); acts.onRunTask(task) }}>{running ? <Loader2 size={15} className="animate-spin" /> : <Bot size={15} strokeWidth={1.8} />}</button>
      )}
      <button type="button" tabIndex={-1} className="weft-icon-btn" data-size="sm" aria-haspopup="menu" aria-label={`${ct('more')} · ${title}`} title={ct('more')} data-testid={`canvas-node-more-${node.id}`}
        onClick={(e) => { e.stopPropagation(); const box = e.currentTarget.getBoundingClientRect(); acts.onMenu(node, { x: box.right - 208, y: box.bottom + 5 }) }}><Ellipsis size={15} /></button>
    </div>
  )
}
