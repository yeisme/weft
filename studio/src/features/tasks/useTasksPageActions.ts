import { pendingMountKey, rememberTaskMount, type TaskMount } from './canvasTaskMount'
import { useQueryClient } from '@tanstack/react-query'
import { canvasQueryKeys, createCanvasNode } from '../../api/endpoints/canvas'
import {
  createTask,
  deleteTask,
  tasksQueryKeys,
  updateTask,
  type CreateTaskRequest,
  type TaskDTO,
  type TaskStatus,
  type UpdateTaskRequest,
} from '../../api/endpoints/tasks'
import { topicsQueryKeys, type TopicDTO } from '../../api/endpoints/topics'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { MENTION_CANDIDATES_QUERY_KEY } from '../../components/markdown/mentionSources'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useUIStore } from '../../state/ui'
import { splitEntityText } from '../ai/agentEntities'
import type { TasksViewMode } from './TasksPageHeaderActions'

export const TASKS_VIEW_STORAGE_KEY = 'weft-tasks-view-mode'
const VALID_VIEW_MODES = new Set<TasksViewMode>([
  'canvas',
  'timeline',
  'kanban',
  'swimlane',
  'checklist',
])

export function resolveInitialTasksViewMode(searchParams: URLSearchParams, scope = ''): TasksViewMode {
  const urlView = searchParams.get('view')?.trim() as TasksViewMode | undefined
  if (urlView && VALID_VIEW_MODES.has(urlView)) return urlView
  if (searchParams.get('board')?.trim() || searchParams.get('node')?.trim()) return 'canvas'
  try {
    const saved = window.localStorage.getItem(TASKS_VIEW_STORAGE_KEY + scope) as TasksViewMode | null
    if (saved && VALID_VIEW_MODES.has(saved)) return saved
  } catch {
    // Ignore storage read failures.
  }
  return 'canvas'
}

export function persistTasksViewMode(mode: TasksViewMode, scope = ''): void {
  try {
    window.localStorage.setItem(TASKS_VIEW_STORAGE_KEY + scope, mode)
  } catch {
    // Ignore storage write errors.
  }
}

export interface UseTasksPageActionsOptions {
  activeBoardId: string
  viewMode: TasksViewMode
  matchesFilters?: (task: TaskDTO) => boolean
  allTasksCount: number
  topics: readonly TopicDTO[]
  assets: readonly AssetDTO[]
  readOnly: boolean
}

export function useTasksPageActions({
  activeBoardId,
  viewMode,
  matchesFilters,
  allTasksCount,
  topics,
  assets,
  readOnly,
}: UseTasksPageActionsOptions) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const stageTaskDispatch = useUIStore((s) => s.stageTaskDispatch)

  const invalidate = () => {
    const refreshed = qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
    void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
    void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(activeBoardId) })
    void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
    void qc.invalidateQueries({ queryKey: ['tagEntities'] })
    void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
    return refreshed
  }

  const handleCreate = async (payload: CreateTaskRequest) => {
    const key = pendingMountKey(qc, activeBoardId)
    const created = await createTask(payload).catch((err) => {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      throw err
    })
    if (viewMode === 'canvas') {
      const request: TaskMount = {
        board_id: activeBoardId,
        kind: 'task',
        ref_id: created.id,
        title: created.title,
        body_md: created.description_md || '',
        x: 120 + (allTasksCount % 4) * 72,
        y: 100 + (allTasksCount % 3) * 64,
        w: 268,
        h: 146,
      }
      try {
        await createCanvasNode(request)
      } catch {
        rememberTaskMount(qc, request, key)
        invalidate()
        return
      }
    }
    invalidate()
    const hidden = viewMode !== 'canvas' && matchesFilters && !matchesFilters(created)
    pushToast({
      tone: 'success', title: t('tasks.createdToast'),
      description: hidden ? (locale === 'zh-CN' ? '新任务在当前筛选范围外，清除筛选即可查看。' : 'Clear filters to see the new task.') : undefined,
    })
  }

  const handleUpdate = async (id: string, payload: UpdateTaskRequest) => {
    await updateTask(id, payload)
    invalidate()
    pushToast({ tone: 'success', title: t('tasks.updatedToast') })
  }

  const handleDelete = async (id: string) => {
    await deleteTask(id)
    invalidate()
    pushToast({ tone: 'success', title: t('tasks.deletedToast') })
  }

  const handlePatchTask = async (task: TaskDTO, patch: UpdateTaskRequest) => {
    if (readOnly) return
    try {
      await updateTask(task.id, patch)
      invalidate()
    } catch (err) {
      const { title, description } = formatActionError(err, t('common.actionFailed'))
      pushToast({ tone: 'error', title, description })
    }
  }

  const handleToggleDone = async (task: TaskDTO) => {
    await handlePatchTask(task, { status: task.status === 'done' ? 'todo' : 'done' })
  }

  const handleMoveStatus = async (task: TaskDTO, nextStatus: TaskStatus) => {
    if (task.status === nextStatus) return
    await handlePatchTask(task, { status: nextStatus })
  }

  const stageTask = (task: TaskDTO) => {
    if (readOnly) return
    const topic = topics.find((item) => item.id === task.topic_id)
    const title = splitEntityText(task.title)
      .map((part) => (typeof part === 'string' ? part : part.title))
      .join('')
    stageTaskDispatch({
      taskId: task.id,
      taskTitle: title,
      priority: task.priority,
      topicName: topic?.name,
      moduleName: topic?.modules?.find((m) => m.id === task.module_id)?.name,
      prompt: agentCopy(locale, task.asset_ids?.length ? 'promptWithAssets' : 'prompt', { title }),
      attachedAssets: (task.asset_ids ?? []).map((id) => {
        const asset = assets.find((a) => a.id === id)
        return {
          id,
          title: asset?.title || id,
          thumbUrl:
            asset?.thumb_url ||
            (asset?.blob?.media_kind === 'image' ? resolveAssetMediaUrl(id, 'thumb256') : undefined),
        }
      }),
      agentId: task.assignee_agent_id,
    })
  }

  return {
    invalidate,
    handleCreate,
    handleUpdate,
    handleDelete,
    handlePatchTask,
    handleToggleDone,
    handleMoveStatus,
    stageTask,
  }
}
