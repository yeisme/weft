import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { canvasQueryKeys, createCanvasNode, deleteCanvasNode } from '../../api/endpoints/canvas'
import { createProject } from '../../api/endpoints/projects'
import { createTask, tasksQueryKeys, updateTask, type TaskDTO } from '../../api/endpoints/tasks'
import {
  createTopic,
  createTopicModule,
  deleteTopic,
  deleteTopicModule,
  topicsQueryKeys,
  updateTopic,
  updateTopicModule,
  type CreateTopicModuleRequest,
  type CreateTopicRequest,
  type TopicDTO,
  type UpdateTopicModuleRequest,
  type UpdateTopicRequest,
} from '../../api/endpoints/topics'
import { MENTION_CANDIDATES_QUERY_KEY } from '../../components/markdown/mentionSources'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from '../vault/undoEvent'

export function useTopicsPageActions(activeTopic: TopicDTO | null, closeTopic: () => void) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const notifyError = () => {
    pushToast({ tone: 'error', title: t('common.actionFailed') })
  }

  const invalidate = useCallback(() => {
    void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
    void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
    void qc.invalidateQueries({ queryKey: ['tagEntities'] })
    void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
  }, [qc])

  const handleCreateTopic = async (payload: CreateTopicRequest) => {
    try {
      await createTopic(payload)
      invalidate()
      pushToast({ tone: 'success', title: t('topics.createdToast') })
      return true
    } catch {
      notifyError()
      return false
    }
  }

  const handleUpdateTopic = async (id: string, payload: UpdateTopicRequest) => {
    try {
      await updateTopic(id, payload)
      invalidate()
      pushToast({ tone: 'success', title: t('topics.updatedToast') })
      return true
    } catch {
      notifyError()
      return false
    }
  }

  const handleDeleteTopic = async (id: string) => {
    try {
      await deleteTopic(id)
      if (activeTopic?.id === id) closeTopic()
      invalidate()
      pushToast({ tone: 'success', title: t('topics.deletedToast') })
      return true
    } catch {
      notifyError()
      return false
    }
  }

  const handlePinTopicToCanvas = async (topic: TopicDTO) => {
    if (daemonReadonly) return
    try {
      const created = await createCanvasNode({
        board_id: 'default',
        kind: 'topic',
        ref_id: topic.id,
        title: topic.name,
        body_md: topic.description || '',
        x: 140 + Math.round(Math.random() * 140),
        y: 120 + Math.round(Math.random() * 120),
        w: 276,
        h: 164,
        color: 'mist',
      })
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
      pushToast({ tone: 'success', title: st('ctx.addedToCanvasToast', { title: topic.name }) })
      let nodeId = created.id
      emitWeftUndo({
        label: st('ctx.undoCanvasAdd', { title: topic.name }),
        undo: async () => {
          await deleteCanvasNode(nodeId)
          void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
        },
        redo: async () => {
          const recreated = await createCanvasNode({
            board_id: 'default',
            kind: 'topic',
            ref_id: topic.id,
            title: topic.name,
            body_md: topic.description || '',
            x: created.x,
            y: created.y,
            w: created.w,
            h: created.h,
            color: 'mist',
          })
          nodeId = recreated.id
          void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
        },
      })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleCreateModule = async (payload: CreateTopicModuleRequest) => {
    if (!activeTopic) return false
    try {
      await createTopicModule(activeTopic.id, payload)
      invalidate()
      pushToast({ tone: 'success', title: t('topics.moduleCreatedToast') })
      return true
    } catch {
      notifyError()
      return false
    }
  }

  const handleUpdateModule = async (moduleId: string, payload: UpdateTopicModuleRequest) => {
    try {
      await updateTopicModule(moduleId, payload)
      invalidate()
      pushToast({ tone: 'success', title: t('topics.moduleUpdatedToast') })
      return true
    } catch {
      notifyError()
      return false
    }
  }

  const handleDeleteModule = async (moduleId: string) => {
    try {
      await deleteTopicModule(moduleId)
      invalidate()
      pushToast({ tone: 'success', title: t('topics.moduleDeletedToast') })
      return true
    } catch {
      notifyError()
      return false
    }
  }

  const handleToggleTask = async (task: TaskDTO) => {
    if (daemonReadonly) return
    try {
      await updateTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' })
      invalidate()
    } catch {
      notifyError()
    }
  }

  const handleQuickAddTask = async (moduleId: string, title: string) => {
    if (!activeTopic || daemonReadonly) return false
    try {
      await createTask({
        title,
        topic_id: activeTopic.id,
        module_id: moduleId,
        priority: 'p2',
        status: 'todo',
        assignee_kind: 'user',
      })
      invalidate()
      pushToast({ tone: 'success', title: t('tasks.createdToast') })
      return true
    } catch {
      notifyError()
      return false
    }
  }

  const handleCreateProjectBrief = async (topic: TopicDTO, onOpenProject: (id: string) => void) => {
    if (daemonReadonly) return
    try {
      const assetIds = new Set<string>()
      if (topic.cover_asset_id) assetIds.add(topic.cover_asset_id)
      const moduleLines = (topic.modules ?? []).map((m) => {
        for (const aid of m.asset_ids ?? []) assetIds.add(aid)
        return `- **${m.name}**${m.summary ? `: ${m.summary}` : ''}`
      })
      const markdownDoc = [
        `# ${topic.name}`,
        topic.description ? `\n${topic.description}` : '',
        moduleLines.length > 0 ? `\n## Modules\n${moduleLines.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
      const created = await createProject({
        title: topic.name,
        summary: topic.description || `${topic.name} brief`,
        markdown_doc: markdownDoc,
        cover_asset_id: topic.cover_asset_id,
        tags: topic.tags,
        asset_ids: [...assetIds],
      })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      pushToast({
        tone: 'success',
        title: m20t('topics.createBriefToast', { title: created.title || topic.name }),
      })
      onOpenProject(created.id)
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return {
    handleCreateTopic,
    handleUpdateTopic,
    handleDeleteTopic,
    handlePinTopicToCanvas,
    handleCreateModule,
    handleUpdateModule,
    handleDeleteModule,
    handleToggleTask,
    handleQuickAddTask,
    handleCreateProjectBrief,
  }
}
