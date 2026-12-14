import { useMemo, type MouseEvent as ReactMouseEvent } from 'react'
import type { CanvasNodeDTO, UpdateCanvasNodeRequest } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { CanvasNodeCardProps } from './CanvasNodeCard'
import type { CanvasNodeVariant } from './canvasHelpers'

export type CanvasNodeHandlers = Pick<
  CanvasNodeCardProps,
  | 'onPointerDownNode'
  | 'onStartResize'
  | 'onStartConnect'
  | 'onFinishConnect'
  | 'onContextMenuNode'
  | 'onToggleCollapse'
  | 'onInlineSaveNote'
  | 'onToggleTaskDone'
  | 'onRunAgent'
  | 'onSendToAgent'
  | 'onOpenNodeDetail'
  | 'onOpenAsset'
  | 'onOpenTaskId'
  | 'onOpenTopic'
  | 'assetTitleMap'
  | 'onSetVariant'
  | 'onNudge'
  | 'onFocusNode'
  | 'nudgeStep'
>

export interface UseCanvasNodeHandlersOptions {
  patchNode: (node: CanvasNodeDTO, patch: UpdateCanvasNodeRequest) => Promise<boolean>
  onPointerDownNode: CanvasNodeHandlers['onPointerDownNode']
  onStartResize: CanvasNodeHandlers['onStartResize']
  onStartConnect: CanvasNodeHandlers['onStartConnect']
  onFinishConnect: CanvasNodeHandlers['onFinishConnect']
  onContextMenuNode: (e: ReactMouseEvent, node: CanvasNodeDTO) => void
  onToggleTaskDone: (task: TaskDTO) => void
  onRunAgent: (task: TaskDTO) => void
  onSendToAgent?: (node: CanvasNodeDTO) => void
  onOpenNodeDetail: (node: CanvasNodeDTO) => void
  onOpenAsset?: (assetId: string) => void
  onOpenTaskId?: (taskId: string) => void
  onOpenTopic?: (topicId: string) => void
  assetTitleMap?: Record<string, string>
  onSetVariant: (node: CanvasNodeDTO, variant: CanvasNodeVariant) => void
  onNudge: (node: CanvasNodeDTO, dx: number, dy: number) => void
  onFocusNode: (node: CanvasNodeDTO) => void
  nudgeStep: number
}

/**
 * The interaction bundle handed to every `CanvasNodeCard`. Kept in its own hook so
 * `SpatialCanvas` stays a wiring/composition file instead of growing a second handler table.
 */
export function useCanvasNodeHandlers(o: UseCanvasNodeHandlersOptions): CanvasNodeHandlers {
  const { patchNode } = o
  return useMemo<CanvasNodeHandlers>(
    () => ({
      onPointerDownNode: o.onPointerDownNode,
      onStartResize: o.onStartResize,
      onStartConnect: o.onStartConnect,
      onFinishConnect: o.onFinishConnect,
      onContextMenuNode: o.onContextMenuNode,
      onToggleCollapse: (n: CanvasNodeDTO) => void patchNode(n, { collapsed: !n.collapsed }),
      onInlineSaveNote: (n: CanvasNodeDTO, title: string, bodyMd: string) =>
        void patchNode(n, { title, body_md: bodyMd }),
      onToggleTaskDone: o.onToggleTaskDone,
      onRunAgent: o.onRunAgent,
      onSendToAgent: o.onSendToAgent,
      onOpenNodeDetail: o.onOpenNodeDetail,
      onOpenAsset: o.onOpenAsset,
      onOpenTaskId: o.onOpenTaskId,
      onOpenTopic: o.onOpenTopic,
      assetTitleMap: o.assetTitleMap,
      onSetVariant: o.onSetVariant,
      onNudge: o.onNudge,
      onFocusNode: o.onFocusNode,
      nudgeStep: o.nudgeStep,
    }),
    [
      o.onPointerDownNode,
      o.onStartResize,
      o.onStartConnect,
      o.onFinishConnect,
      o.onContextMenuNode,
      o.onToggleTaskDone,
      o.onRunAgent,
      o.onSendToAgent,
      o.onOpenNodeDetail,
      o.onOpenAsset,
      o.onOpenTaskId,
      o.onOpenTopic,
      o.assetTitleMap,
      o.onSetVariant,
      o.onNudge,
      o.onFocusNode,
      o.nudgeStep,
      patchNode,
    ],
  )
}
