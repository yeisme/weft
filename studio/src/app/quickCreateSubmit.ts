import type { QueryClient } from '@tanstack/react-query'
import {
  canvasQueryKeys,
  createCanvasNode,
  deleteCanvasNode,
} from '../api/endpoints/canvas'
import { captureUrl } from '../api/endpoints/capture'
import { createProject, deleteProject } from '../api/endpoints/projects'
import {
  createResearchWatch,
  researchQueryKeys,
  type ResearchSchedule,
} from '../api/endpoints/research'
import { searchQueryKeys } from '../api/endpoints/search'
import { createTask, deleteTask, tasksQueryKeys } from '../api/endpoints/tasks'
import { createTopic, deleteTopic, topicsQueryKeys } from '../api/endpoints/topics'
import { createCollection, deleteCollection } from '../api/endpoints/vault'
import type { TranslatorFn } from '../i18n'
import { queryKeys } from '../state/queryClient'
import type { QuickCreateActionId } from '../state/ui'
import { dispatchRegisterUndo } from '../state/undoStore'
import { buildLibraryUrl } from './router'

export type { ResearchSchedule }

export interface QuickCreatePayload {
  step: Exclude<QuickCreateActionId, 'menu' | 'local'>
  urlInput: string
  titleInput: string
  notesInput: string
  enableWatch: boolean
  watchSchedule: ResearchSchedule
  watchPrompt: string
  taskPriority: 'p0' | 'p1' | 'p2' | 'p3'
  topicColor: string
  smartQuery: string
}

async function createResearchWatchBestEffort(body: {
  target_kind: 'topic' | 'asset'
  target_id: string
  name: string
  urls: string[]
  schedule: ResearchSchedule
  prompt?: string
}): Promise<boolean> {
  try {
    await createResearchWatch({ ...body, enabled: true })
    return true
  } catch {
    return false
  }
}

export async function executeQuickCreate(
  payload: QuickCreatePayload,
  qc: QueryClient,
  t: TranslatorFn,
): Promise<{ toast: string; navigateTo?: string } | null> {
  if (payload.step === 'url') {
    const cleanUrl = payload.urlInput.trim()
    if (!cleanUrl) return null
    const res = await captureUrl({
      url: cleanUrl,
      title: payload.titleInput.trim() || undefined,
      note: payload.notesInput.trim() || undefined,
    })
    let watched = false
    if (payload.enableWatch && res.asset?.id) {
      watched = await createResearchWatchBestEffort({
        target_kind: 'asset',
        target_id: res.asset.id,
        name: payload.titleInput.trim() || cleanUrl,
        urls: [cleanUrl],
        schedule: payload.watchSchedule,
        prompt: payload.watchPrompt.trim() || undefined,
      })
    }
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
    if (watched) {
      void qc.invalidateQueries({ queryKey: researchQueryKeys.watchesAll })
      void qc.invalidateQueries({ queryKey: researchQueryKeys.digestsAll })
    }
    return {
      toast: watched ? t('quickCreate.createdUrlWatchToast') : t('quickCreate.createdUrlToast'),
    }
  }

  if (payload.step === 'task') {
    const cleanTitle = payload.titleInput.trim()
    if (!cleanTitle) return null
    const created = await createTask({
      title: cleanTitle,
      priority: payload.taskPriority,
      description_md: payload.notesInput.trim() || undefined,
      status: 'todo',
    })
    const nodePos = {
      x: 160 + Math.round(Math.random() * 140),
      y: 120 + Math.round(Math.random() * 100),
      w: 268,
      h: 146,
    }
    const createdNode = await createCanvasNode({
      board_id: 'default',
      kind: 'task',
      ref_id: created.id,
      title: created.title,
      body_md: created.description_md || '',
      ...nodePos,
    }).catch(() => null)

    let activeTaskId = created.id
    let activeNodeId = createdNode?.id ?? ''
    const invalidateTaskAndCanvas = () => {
      void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
    }

    dispatchRegisterUndo({
      label: `${t('tasks.newTask')}: ${created.title}`,
      undo: async () => {
        if (activeNodeId) {
          await deleteCanvasNode(activeNodeId).catch(() => undefined)
        }
        await deleteTask(activeTaskId)
        invalidateTaskAndCanvas()
      },
      redo: async () => {
        const recreated = await createTask({
          title: created.title,
          priority: created.priority,
          description_md: created.description_md,
          status: created.status,
        })
        activeTaskId = recreated.id
        const nextNode = await createCanvasNode({
          board_id: 'default',
          kind: 'task',
          ref_id: recreated.id,
          title: recreated.title,
          body_md: recreated.description_md || '',
          ...nodePos,
        }).catch(() => null)
        activeNodeId = nextNode?.id ?? ''
        invalidateTaskAndCanvas()
      },
    })
    invalidateTaskAndCanvas()
    return { toast: t('quickCreate.createdTaskToast'), navigateTo: '/tasks' }
  }

  if (payload.step === 'topic') {
    const cleanName = payload.titleInput.trim()
    if (!cleanName) return null
    const created = await createTopic({
      name: cleanName,
      description: payload.notesInput.trim() || undefined,
      color: payload.topicColor,
      status: 'active',
    })
    let watched = false
    const watchUrl = payload.urlInput.trim()
    if (watchUrl) {
      watched = await createResearchWatchBestEffort({
        target_kind: 'topic',
        target_id: created.id,
        name: cleanName,
        urls: [watchUrl],
        schedule: payload.watchSchedule,
        prompt: payload.watchPrompt.trim() || undefined,
      })
    }
    let activeTopicId = created.id
    const invalidateTopics = () => {
      void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
      void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      if (watched) {
        void qc.invalidateQueries({ queryKey: researchQueryKeys.watchesAll })
        void qc.invalidateQueries({ queryKey: researchQueryKeys.digestsAll })
      }
    }
    dispatchRegisterUndo({
      label: `${t('topics.newTopic')}: ${created.name}`,
      undo: async () => {
        await deleteTopic(activeTopicId)
        invalidateTopics()
      },
      redo: async () => {
        const recreated = await createTopic({
          name: created.name,
          description: created.description,
          color: created.color,
          status: created.status,
        })
        activeTopicId = recreated.id
        invalidateTopics()
      },
    })
    invalidateTopics()
    return {
      toast: watched ? t('quickCreate.createdTopicWatchToast') : t('quickCreate.createdTopicToast'),
      navigateTo: '/topics',
    }
  }

  if (payload.step === 'project') {
    const cleanName = payload.titleInput.trim()
    if (!cleanName) return null
    const created = await createProject({
      title: cleanName,
      summary: payload.notesInput.trim() || undefined,
      stage: 'building',
    })
    let activeProjectId = created.id
    dispatchRegisterUndo({
      label: `${t('quickCreate.actionProject')}: ${created.title}`,
      undo: async () => {
        await deleteProject(activeProjectId)
        void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
        void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      },
      redo: async () => {
        const recreated = await createProject({
          title: created.title,
          summary: created.summary,
          stage: 'building',
        })
        activeProjectId = recreated.id
        void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
        void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
      },
    })
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    void qc.invalidateQueries({ queryKey: searchQueryKeys.all })
    return { toast: t('quickCreate.createdProjectToast'), navigateTo: `/build/${created.id}` }
  }

  const cleanName = payload.titleInput.trim()
  const cleanQuery = payload.smartQuery.trim()
  if (!cleanName || !cleanQuery) return null
  const created = await createCollection({
    name: cleanName,
    kind: 'smart',
    query_expr: cleanQuery,
  })
  let activeCollectionId = created.id
  dispatchRegisterUndo({
    label: `${t('nav.newSmartFolder')}: ${created.name}`,
    undo: async () => {
      await deleteCollection(activeCollectionId)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    },
    redo: async () => {
      const recreated = await createCollection({
        name: created.name,
        kind: 'smart',
        query_expr: cleanQuery,
      })
      activeCollectionId = recreated.id
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    },
  })
  void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
  void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
  return {
    toast: t('quickCreate.createdSmartFolderToast'),
    navigateTo: buildLibraryUrl({ q: cleanQuery }),
  }
}
