import type { TaskDTO } from '../../api/endpoints/tasks'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import type { useSpatialCanvasController } from './useSpatialCanvasController'

interface CanvasRetryNoticeProps {
  ctrl: Pick<ReturnType<typeof useSpatialCanvasController>, 'loadFailed' | 'reload' | 'pendingMounts' | 'mountBusy' | 'retryMount'>
  readOnly: boolean
  tasksById: ReadonlyMap<string, TaskDTO>
}

export function CanvasRetryNotice({ ctrl, readOnly, tasksById }: CanvasRetryNoticeProps) {
  const { locale } = useM13SpatialT()
  const isZh = locale === 'zh-CN'
  if (!ctrl.loadFailed && (readOnly || !ctrl.pendingMounts.length)) return null
  return (
    <div
      role="alert"
      className="absolute left-1/2 top-16 z-40 max-h-48 -translate-x-1/2 overflow-auto rounded-lg bg-[var(--bg-surface)] p-3 text-sm shadow-md"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {ctrl.loadFailed && (
        <div>
          {isZh ? '画布加载失败' : 'Canvas failed to load'}
          <button className="ml-3 underline" onClick={() => void ctrl.reload()}>{isZh ? '重试' : 'Retry'}</button>
        </div>
      )}
      {!readOnly && ctrl.pendingMounts.map((request) => (
        <div key={request.ref_id}>
          {isZh ? '任务已创建，未能确认已添加到画布' : 'Task created, canvas placement unconfirmed'} · {request.title || tasksById.get(request.ref_id)?.title || request.ref_id}
          <button className="ml-3 underline" disabled={ctrl.mountBusy} onClick={() => void ctrl.retryMount(request)}>
            {isZh ? '重试添加到画布' : 'Retry placement'}
          </button>
        </div>
      ))}
    </div>
  )
}
