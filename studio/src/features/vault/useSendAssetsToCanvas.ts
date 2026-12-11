import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { canvasQueryKeys, createCanvasNode, deleteCanvasNode } from '../../api/endpoints/canvas'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from './undoEvent'

const CARD_W = 256
const CARD_H = 196
const STEP_X = 288
const STEP_Y = 232
const COLS = 4

function nodeSpec(asset: AssetDTO, idx: number) {
  return {
    board_id: 'default',
    kind: 'asset' as const,
    ref_id: asset.id,
    title: asset.title || asset.id,
    body_md: asset.summary || asset.excerpt || '',
    x: 120 + (idx % COLS) * STEP_X,
    y: 120 + Math.floor(idx / COLS) * STEP_Y,
    w: CARD_W,
    h: CARD_H,
  }
}

/** "Send to Spatial Canvas" from the batch dock: creates one node per asset and registers undo/redo. */
export function useSendAssetsToCanvas(onDone: () => void) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [sending, setSending] = useState(false)
  // The ids of the nodes currently on the canvas, swapped by undo / redo.
  const liveIdsRef = useRef<string[]>([])

  const invalidateBoard = () => {
    void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
    void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
  }

  const createAll = async (specs: ReturnType<typeof nodeSpec>[]) => {
    const ids: string[] = []
    for (const spec of specs) ids.push((await createCanvasNode(spec)).id)
    liveIdsRef.current = ids
    invalidateBoard()
    return ids
  }

  const deleteLive = async () => {
    for (const id of liveIdsRef.current) await deleteCanvasNode(id)
    invalidateBoard()
  }

  const sendToCanvas = async (assets: AssetDTO[]) => {
    if (sending || assets.length === 0) return
    setSending(true)
    const specs = assets.map(nodeSpec)
    try {
      const count = (await createAll(specs)).length
      pushToast({ tone: 'success', title: t('library.batchAddedToCanvasToast', { count }) })
      emitWeftUndo({
        label: t('library.batchUndoCanvasLabel', { count: liveIdsRef.current.length }),
        undo: deleteLive,
        redo: async () => {
          await createAll(specs)
        },
      })
      onDone()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSending(false)
    }
  }

  return { sending, sendToCanvas }
}
