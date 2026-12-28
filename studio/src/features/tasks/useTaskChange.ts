import { useQueryClient } from '@tanstack/react-query'
import { canvasQueryKeys } from '../../api/endpoints/canvas'
import { tasksQueryKeys, updateTask, type TaskDTO, type UpdateTaskRequest } from '../../api/endpoints/tasks'
import { topicsQueryKeys } from '../../api/endpoints/topics'
import { formatActionError } from '../../api/errorMessage'
import { MENTION_CANDIDATES_QUERY_KEY } from '../../components/markdown/mentionSources'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { undoTrouble } from '../../state/undoTrouble'

/** The values a change is about to replace, in the form that puts them back. */
function before(task: TaskDTO, patch: UpdateTaskRequest): UpdateTaskRequest {
  const was: Record<string, unknown> = {}
  for (const key of Object.keys(patch)) was[key] = (task as unknown as Record<string, unknown>)[key] ?? (key === 'source_md_line' ? 0 : '')
  return was as UpdateTaskRequest
}

/** Changes a task from anywhere, so that it can be taken back with the same keys as everything else. */
export function useTaskChange() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const refresh = () => {
    const done = qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
    for (const queryKey of [topicsQueryKeys.all, canvasQueryKeys.boards, ['canvasBoard'], ['tagEntities'], MENTION_CANDIDATES_QUERY_KEY]) void qc.invalidateQueries({ queryKey })
    return done
  }
  /** `said` tells what happened where the task leaves the screen with it. */
  const change = async (task: TaskDTO, patch: UpdateTaskRequest, label: string, said = false) => {
    if (useUIStore.getState().daemonReadonly) return false
    const { pushToast } = useUIStore.getState()
    const was = before(task, patch)
    try {
      await updateTask(task.id, patch)
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      return false
    }
    void refresh()
    const step = (values: UpdateTaskRequest) => async () => { await updateTask(task.id, values); void refresh() }
    const id = useUndoStore.getState().push({ label, scope: 'tasks', undo: step(was), redo: step(patch) })
    if (said) pushToast({
      tone: 'success', title: label,
      action: { label: zh ? '撤销' : 'Undo', run: () => void useUndoStore.getState().undoStep(id).catch((err: unknown) => pushToast(undoTrouble(err, zh ? '没能撤销' : 'Could not undo that'))) },
    })
    return true
  }
  return { change, refresh }
}
