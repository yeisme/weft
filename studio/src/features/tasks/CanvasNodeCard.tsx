import { memo, useLayoutEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent } from 'react'
import { ChevronRight } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import type { InlineMarkdownHandlers } from '../../components/markdown/WeftMarkdownInline'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { KindMark } from '../vault/objects/KindMark'
import type { CanvasNodeActs } from './canvasActs'
import { useCanvasCopyT } from './canvasCopy'
import { CanvasConnectPorts } from './CanvasConnectPorts'
import { buildCanvasEntityPayload } from './canvasEntityPayload'
import { AssetFace, ScreenFace, WordsFace } from './CanvasFaces'
import { CanvasGroupFace } from './CanvasGroupFace'
import { CANVAS_NUDGE_STEP, canvasKindLabelKey, canvasTint, effectiveNodeHeight, resolveNodeVariant } from './canvasHelpers'
import { groundOf } from './canvasLook'
import { CanvasNodeTools } from './CanvasNodeTools'
import { CanvasNoteFace } from './CanvasNoteFace'

export interface CanvasNodeCardProps {
  node: CanvasNodeDTO
  /** What it stands on, so that nothing shines through words. */
  ground?: string
  selected: boolean
  searchMatched?: boolean
  animatePosition?: boolean
  /** Writing on it is asked for from outside. */
  writing?: boolean
  /** A line is being drawn, and it could end here. */
  takesLine?: boolean
  readOnly: boolean
  runningTaskId: string | null
  linkedTask?: TaskDTO
  linkedAsset?: AssetDTO
  linkedTopic?: TopicDTO
  linkedDigest?: ResearchDigestDTO
  /** How many cards a group holds. */
  count?: number
  assetTitleMap?: Record<string, string>
  acts: CanvasNodeActs
}

const WAYS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/** One thing on the board: where it lies, what it can be asked, and its face. Tab stops here once; the keys do the rest. */
export const CanvasNodeCard = memo(function CanvasNodeCard({
  node, ground = groundOf(), selected, searchMatched = false, animatePosition = false, writing = false, takesLine = false, readOnly, runningTaskId, linkedTask, linkedAsset, linkedTopic, linkedDigest, count = 0, assetTitleMap, acts,
}: CanvasNodeCardProps) {
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const card = useRef<HTMLDivElement>(null)
  // Where it lies is true at once; only the way there is shown when the board is tidied up.
  const was = useRef({ x: node.x, y: node.y })
  useLayoutEffect(() => {
    const el = card.current
    const dx = was.current.x - node.x
    const dy = was.current.y - node.y
    was.current = { x: node.x, y: node.y }
    if (!el || !animatePosition || (!dx && !dy)) return
    el.style.setProperty('--from-x', `${dx}px`)
    el.style.setProperty('--from-y', `${dy}px`)
    el.classList.add('weft-arrange')
    return () => {
      el.classList.remove('weft-arrange')
      el.style.removeProperty('--from-x')
      el.style.removeProperty('--from-y')
    }
  }, [animatePosition, node.x, node.y])

  const { kind } = node
  const group = kind === 'frame'
  const folded = Boolean(node.collapsed)
  const height = effectiveNodeHeight(node)
  const tint = canvasTint(node.color, kind)
  const title = linkedTask?.title || linkedAsset?.title || linkedTopic?.name || linkedDigest?.title || node.title || st(canvasKindLabelKey(kind))
  const payload = useMemo(() => buildCanvasEntityPayload(node, linkedTask, linkedAsset, linkedTopic, linkedDigest), [linkedAsset, linkedDigest, linkedTask, linkedTopic, node])
  const handlers = useMemo<InlineMarkdownHandlers>(() => ({
    assetTitleMap,
    onAssetClick: acts.onOpenAsset,
    onEntityClick: (what, id) => { if (what === 'task') acts.onOpenTaskId(id); else if (what === 'topic' || what === 'module') acts.onOpenTopic(id) },
  }), [acts, assetTitleMap])
  const seen = !folded && ((kind === 'asset' && linkedAsset) || kind === 'prototype')
  const face = group ? 'group' : folded ? 'line' : seen ? 'thing' : kind === 'note' || tint.swatch ? 'paper' : 'words'

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    // Only what is pressed on the card itself, and not what is written in it.
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return
    const way = WAYS[e.key]
    const step = CANVAS_NUDGE_STEP * (e.shiftKey ? 4 : 1)
    const menu = e.key.toLowerCase() === 'm' || e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')
    if (way && !readOnly) acts.onNudge(node, way[0] * step, way[1] * step)
    else if (e.key === 'Enter') acts.onEnter(node)
    else if (e.key === ' ') acts.onFocusNode(node)
    else if (menu) { const box = e.currentTarget.getBoundingClientRect(); acts.onMenu(node, { x: box.left + 16, y: box.top + 16 }) }
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const words = <WordsFace node={node} title={title} readOnly={readOnly} task={linkedTask} topic={linkedTopic} digest={linkedDigest} handlers={handlers} writing={writing} acts={acts} />
  return (
    <div ref={card} className="weft-node" data-testid={`canvas-node-${node.id}`} data-node-id={node.id} data-node-kind={kind} data-face={face} data-node-variant={group ? undefined : resolveNodeVariant(node)} data-node-color={tint.swatch?.id}
      data-selected={selected ? 'true' : undefined} data-search-match={searchMatched ? 'true' : undefined} data-takes={takesLine || undefined}
      role="group" aria-label={ct('cardAria', { title })} aria-description={readOnly ? undefined : ct('keysHint')} tabIndex={0}
      style={{ left: node.x, top: node.y, width: node.w || 260, height, zIndex: group ? Math.min(9, Math.max(1, node.z_index)) : 20 + Math.max(1, node.z_index), '--ground': group ? groundOf(node) : ground, '--paper': tint.surface } as CSSProperties}
      onPointerDown={(e) => acts.onPointerDownNode(node, e)} onPointerUp={(e) => { if (takesLine) { e.stopPropagation(); acts.onFinishConnect(node.id) } }}
      onDoubleClick={(e) => { e.stopPropagation(); if (kind !== 'note' && !group) acts.onOpen(node) }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); acts.onMenu(node, { x: e.clientX, y: e.clientY }) }}
      onKeyDown={keys} onFocus={(e) => { if (e.target === e.currentTarget) acts.onFocusNode(node) }}>
      {group ? <CanvasGroupFace node={node} readOnly={readOnly} count={count} writing={writing} acts={acts} />
        : folded ? <div className="weft-node-head">{linkedAsset ? <KindMark asset={linkedAsset} size={16} /> : linkedTopic && <i className="weft-dot" style={linkedTopic.color ? { background: linkedTopic.color } : undefined} />}<h3 className="weft-node-name" data-done={linkedTask?.status === 'done' || undefined}>{title}</h3></div>
          : kind === 'asset' && linkedAsset ? <AssetFace node={node} asset={linkedAsset} />
            : kind === 'prototype' ? <ScreenFace node={node} title={title} />
              : kind === 'note' ? <CanvasNoteFace node={node} readOnly={readOnly} writing={writing} handlers={handlers} acts={acts} />
                : words}
      {folded && <button type="button" tabIndex={-1} className="weft-icon-btn weft-node-unfold" data-size="sm" aria-label={`${ct('unfold')} · ${title}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); acts.onFold(node) }}><ChevronRight size={15} /></button>}
      {!readOnly && <CanvasNodeTools node={node} title={title} task={linkedTask} running={Boolean(linkedTask && runningTaskId === linkedTask.id)} payload={payload} acts={acts} />}
      {!readOnly && !group && <CanvasConnectPorts node={node} height={height} onStartConnect={acts.onStartConnect} />}
      {!readOnly && !folded && <button type="button" tabIndex={-1} className="weft-node-size" aria-label={ct('resizeAria')} data-testid={`canvas-resize-${node.id}`} onPointerDown={(e) => acts.onStartResize(node, e)} onClick={(e) => e.stopPropagation()} />}
    </div>
  )
})
