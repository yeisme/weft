import type { TaskDTO } from '../../api/endpoints/tasks'
import { useI18n } from '../../i18n'
import type { useSpatialCanvasController } from './useSpatialCanvasController'

interface CanvasRetryNoticeProps {
  ctrl: Pick<ReturnType<typeof useSpatialCanvasController>, 'loadFailed' | 'reload' | 'pendingMounts' | 'mountBusy' | 'retryMount'>
  readOnly: boolean
  tasksById: ReadonlyMap<string, TaskDTO>
}

/** What did not work, and the way to try it again. */
export function CanvasRetryNotice({ ctrl, readOnly, tasksById }: CanvasRetryNoticeProps) {
  const zh = useI18n().locale === 'zh-CN'
  if (!ctrl.loadFailed && (readOnly || !ctrl.pendingMounts.length)) return null
  return (
    <div role="alert" className="weft-canvas-say weft-popover max-h-48 flex-col overflow-auto" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {ctrl.loadFailed && <p className="flex items-center gap-2">{zh ? '这张画布没能打开' : 'This board could not be opened'}<button type="button" className="weft-tool" onClick={() => void ctrl.reload()}>{zh ? '重试' : 'Retry'}</button></p>}
      {!readOnly && ctrl.pendingMounts.map((request) => (
        <p key={request.ref_id} className="flex items-center gap-2">
          <span>{zh ? '任务已经建好，但没能放到画布上' : 'The task is made, but it could not be put on the board'} · {request.title || tasksById.get(request.ref_id)?.title || request.ref_id}</span>
          <button type="button" className="weft-tool shrink-0" disabled={ctrl.mountBusy} onClick={() => void ctrl.retryMount(request)}>{zh ? '重试添加到画布' : 'Retry placement'}</button>
        </p>
      ))}
    </div>
  )
}
