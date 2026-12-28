import { useQueryClient } from '@tanstack/react-query'
import { createCanvasNode } from '../../api/endpoints/canvas'
import { createTask, deleteTask, updateTask, type CreateTaskRequest, type TaskDTO, type UpdateTaskRequest } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useUIStore } from '../../state/ui'
import { splitEntityText } from '../ai/agentEntities'
import { pictureUrl } from '../vault/media/mediaKind'
import { pendingMountKey, rememberTaskMount, type TaskMount } from './canvasTaskMount'
import { taskStatusLabelKey } from './taskHelpers'
import { dueWords } from './taskTimelineHelpers'
import { useTaskChange } from './useTaskChange'

export function useTasksPageActions({ activeBoardId, canvas, isShown, allTasksCount, topics, assets }: {
  activeBoardId: string
  canvas: boolean
  /** Whether a task shows where somebody is, with the filter they have on. */
  isShown: (task: TaskDTO) => boolean
  allTasksCount: number
  topics: readonly TopicDTO[]
  assets: readonly AssetDTO[]
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const stageTaskDispatch = useUIStore((s) => s.stageTaskDispatch)
  const { change, refresh } = useTaskChange()

  const create = async (payload: CreateTaskRequest) => {
    const key = pendingMountKey(qc, activeBoardId)
    const created = await createTask(payload).catch((err) => {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      throw err
    })
    if (canvas) {
      const request: TaskMount = {
        board_id: activeBoardId, kind: 'task', ref_id: created.id, title: created.title, body_md: created.description_md || '',
        x: 120 + (allTasksCount % 4) * 72, y: 100 + (allTasksCount % 3) * 64, w: 268, h: 146,
      }
      try {
        await createCanvasNode(request)
      } catch {
        rememberTaskMount(qc, request, key)
        void refresh()
        return
      }
    }
    void refresh()
    // A task that shows up under the hand needs no words. One that does not would seem to be lost.
    if (!canvas && !isShown(created)) pushToast({ tone: 'success', title: t('tasks.createdToast'), description: zh ? '它不在当前的筛选里，清除筛选就能看到。' : 'The filter hides it. Clear the filter to see it.' })
  }

  const update = async (id: string, payload: UpdateTaskRequest) => {
    await updateTask(id, payload)
    void refresh()
    pushToast({ tone: 'success', title: t('tasks.updatedToast') })
  }

  const remove = async (id: string) => {
    try {
      await deleteTask(id)
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      throw err
    }
    void refresh()
    pushToast({ tone: 'success', title: t('tasks.deletedToast') })
  }

  /** What a change says in the list of things that can be taken back. */
  const words = (task: TaskDTO, patch: UpdateTaskRequest) => {
    const what = patch.status ? t(taskStatusLabelKey(patch.status))
      : patch.priority ? patch.priority.toUpperCase()
        : patch.due_at !== undefined ? dueWords(patch.due_at, locale) || (zh ? '不定日期' : 'no date')
          : ''
    return zh ? `「${task.title}」${what ? `改为${what}` : '已修改'}` : `“${task.title}” ${what ? `is now ${what}` : 'changed'}`
  }
  const patch = (task: TaskDTO, values: UpdateTaskRequest) => change(task, values, words(task, values))
  const toggle = (task: TaskDTO) => patch(task, { status: task.status === 'done' ? 'todo' : 'done' })

  const stage = (task: TaskDTO) => {
    if (useUIStore.getState().daemonReadonly) return
    const topic = topics.find((item) => item.id === task.topic_id)
    const title = splitEntityText(task.title).map((part) => (typeof part === 'string' ? part : part.title)).join('')
    stageTaskDispatch({
      taskId: task.id, taskTitle: title, priority: task.priority, topicName: topic?.name, moduleName: topic?.modules?.find((m) => m.id === task.module_id)?.name,
      prompt: agentCopy(locale, task.asset_ids?.length ? 'promptWithAssets' : 'prompt', { title }),
      attachedAssets: (task.asset_ids ?? []).map((id) => {
        const asset = assets.find((a) => a.id === id)
        return { id, title: asset?.title || id, thumbUrl: pictureUrl(asset) }
      }),
      agentId: task.assignee_agent_id,
    })
  }

  return { refresh, create, update, remove, patch, toggle, stage }
}
