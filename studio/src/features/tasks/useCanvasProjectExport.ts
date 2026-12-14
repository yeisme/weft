import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { exportCanvasToProject } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { translate } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

/**
 * Canvas → Build hand-off (#8): the single primary next-step action of the canvas, shared by the
 * toolbar CTA so the board converts into a Build project in one click instead of hiding the action
 * inside the export menu.
 */
export function useCanvasProjectExport(
  boardId: string,
  boardTitle: string | undefined,
  onExportedProject: (projectId: string) => void,
) {
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const { st } = useM13SpatialT()
  const [busy, setBusy] = useState(false)

  const exportProject = useCallback(async (): Promise<string | null> => {
    if (busy) return null
    setBusy(true)
    try {
      const res = await exportCanvasToProject(boardId, boardTitle ? { title: boardTitle } : {})
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      pushToast({
        tone: 'success',
        title: st('canvas.exportProjectToast', {
          title: res.project.title || boardTitle || boardId,
          count: res.linked_asset_count ?? 0,
        }),
      })
      onExportedProject(res.project.id)
      return res.project.id
    } catch {
      pushToast({ tone: 'error', title: translate('common.actionFailed') })
      return null
    } finally {
      setBusy(false)
    }
  }, [boardId, boardTitle, busy, onExportedProject, pushToast, qc, st])

  return { exportProject, busy }
}
