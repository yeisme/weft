import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import type { CanvasNodeActs } from './canvasActs'
import { useCanvasCopyT } from './canvasCopy'
import { CanvasNameField } from './CanvasNameField'

/** A ground under what belongs together, with a name at its head. */
export function CanvasGroupFace({ node, readOnly, count, writing, acts }: { node: CanvasNodeDTO; readOnly: boolean; count: number; writing: boolean; acts: CanvasNodeActs }) {
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const topicColor = node.color?.startsWith('#') ? node.color : undefined
  const note = node.body_md?.trim() || (count || readOnly ? '' : ct('emptyGroup'))
  return (
    <header className="weft-node-area-head">
      <div className="weft-node-head">
        {topicColor && <i className="weft-dot" style={{ background: topicColor }} />}
        <CanvasNameField name={node.title || st('canvas.kindFrame')} label={ct('rename')} testId={`canvas-group-name-${node.id}`} writing={writing} readOnly={readOnly} onWriting={acts.onWriting} onName={(name) => acts.onWrite(node, name, node.body_md ?? '')} />
        {count > 0 && <small>{count}</small>}
      </div>
      {!node.collapsed && note && <p>{note}</p>}
    </header>
  )
}
