import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'

/** Everything that a card on the board, or a line between two of them, can ask for. */
export interface CanvasNodeActs {
  onPointerDownNode: (node: CanvasNodeDTO, e: ReactPointerEvent<HTMLDivElement>) => void
  onStartResize: (node: CanvasNodeDTO, e: ReactPointerEvent<HTMLButtonElement>) => void
  onStartConnect: (node: CanvasNodeDTO, x: number, y: number, e: ReactPointerEvent<HTMLButtonElement>) => void
  onFinishConnect: (targetId: string) => void
  /** Opens everything that can be done with it, at a place of the window. */
  onMenu: (node: CanvasNodeDTO, at: { x: number; y: number }) => void
  onWrite: (node: CanvasNodeDTO, title: string, bodyMd: string) => void
  /** Writing on it has begun, so nothing has to begin it any more. */
  onWriting: () => void
  onFold: (node: CanvasNodeDTO) => void
  onToggleTask: (task: TaskDTO) => void
  onNameTask: (task: TaskDTO, title: string) => void
  onRunTask: (task: TaskDTO) => void
  onOpen: (node: CanvasNodeDTO) => void
  /** Enter, on the card that has the keys. */
  onEnter: (node: CanvasNodeDTO) => void
  onFocusNode: (node: CanvasNodeDTO) => void
  onNudge: (node: CanvasNodeDTO, dx: number, dy: number) => void
  onOpenAsset: (assetId: string) => void
  onOpenTaskId: (taskId: string) => void
  onOpenTopic: (topicId: string) => void
  onSelectEdge: (edge: CanvasEdgeDTO | null) => void
  onDeleteEdge: (edge: CanvasEdgeDTO) => void
}

/** The same functions for as long as the board is open. Moving the view then draws no card anew. */
export function useSteadyActs(now: CanvasNodeActs): CanvasNodeActs {
  const latest = useRef(now)
  useLayoutEffect(() => { latest.current = now })
  const [steady] = useState<CanvasNodeActs>(() => ({
    onPointerDownNode: (...a) => latest.current.onPointerDownNode(...a),
    onStartResize: (...a) => latest.current.onStartResize(...a),
    onStartConnect: (...a) => latest.current.onStartConnect(...a),
    onFinishConnect: (...a) => latest.current.onFinishConnect(...a),
    onMenu: (...a) => latest.current.onMenu(...a),
    onWrite: (...a) => latest.current.onWrite(...a),
    onWriting: () => latest.current.onWriting(),
    onFold: (...a) => latest.current.onFold(...a),
    onToggleTask: (...a) => latest.current.onToggleTask(...a),
    onNameTask: (...a) => latest.current.onNameTask(...a),
    onRunTask: (...a) => latest.current.onRunTask(...a),
    onOpen: (...a) => latest.current.onOpen(...a),
    onEnter: (...a) => latest.current.onEnter(...a),
    onFocusNode: (...a) => latest.current.onFocusNode(...a),
    onNudge: (...a) => latest.current.onNudge(...a),
    onOpenAsset: (...a) => latest.current.onOpenAsset(...a),
    onOpenTaskId: (...a) => latest.current.onOpenTaskId(...a),
    onOpenTopic: (...a) => latest.current.onOpenTopic(...a),
    onSelectEdge: (...a) => latest.current.onSelectEdge(...a),
    onDeleteEdge: (...a) => latest.current.onDeleteEdge(...a),
  }))
  return steady
}
