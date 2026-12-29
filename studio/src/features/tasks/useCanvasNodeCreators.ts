import { useCallback, useState } from 'react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { DEFAULT_NOTE_COLOR } from './canvasHelpers'

export interface UseCanvasNodeCreatorsOptions {
  createNode: (req: {
    kind: 'note' | 'frame'
    title: string
    body_md?: string
    x: number
    y: number
    w: number
    h: number
    color?: string
    z_index?: number
  }) => Promise<CanvasNodeDTO | null>
  createTaskNodeAt: (x: number, y: number) => Promise<{ node: CanvasNodeDTO } | null>
  /** Sticky identity color: a `design/swatches.ts` id (never a semantic --ok/--signal/--danger token). */
  defaultNoteColor?: string
}

/** Note / frame / task creation shared by the toolbar, context menu and double-click. */
export function useCanvasNodeCreators(
  createNode: UseCanvasNodeCreatorsOptions['createNode'],
  createTaskNodeAt: UseCanvasNodeCreatorsOptions['createTaskNodeAt'],
  defaultNoteColor: UseCanvasNodeCreatorsOptions['defaultNoteColor'] = DEFAULT_NOTE_COLOR,
) {
  const { st } = useM13SpatialT()
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)

  const createNoteAt = useCallback(
    async (x: number, y: number) => {
      const created = await createNode({
        kind: 'note',
        title: '',
        body_md: '',
        x,
        y,
        w: 248,
        h: 168,
        color: defaultNoteColor,
      })
      if (created) setEditingNoteId(created.id)
      return created
    },
    [createNode, defaultNoteColor],
  )

  const createFrameAt = useCallback(
    async (x: number, y: number) => {
      const created = await createNode({
        kind: 'frame',
        title: st('canvas.defaultFrameTitle'),
        x,
        y,
        w: 440,
        h: 300,
        z_index: 1,
      })
      if (created) setEditingNoteId(created.id)
    },
    [createNode, st],
  )

  /** A task begins with its name, written where it stands. */
  const createTaskAt = useCallback(
    async (x: number, y: number) => {
      const made = await createTaskNodeAt(x, y)
      if (made) setEditingNoteId(made.node.id)
    },
    [createTaskNodeAt],
  )

  return { editingNoteId, setEditingNoteId, createNoteAt, createFrameAt, createTaskAt }
}
