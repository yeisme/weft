import type { QueryClient } from '@tanstack/react-query'
import { request } from '../api/client'
import { captureUrl } from '../api/endpoints/capture'
import { createProject, deleteProject } from '../api/endpoints/projects'
import { createTask, deleteTask, tasksQueryKeys } from '../api/endpoints/tasks'
import { createTopic, deleteTopic, topicsQueryKeys } from '../api/endpoints/topics'
import { createCollection, deleteCollection } from '../api/endpoints/vault'
import type { TranslatorFn } from '../i18n'
import { queryKeys } from '../state/queryClient'
import type { QuickCreateActionId } from '../state/ui'
import { dispatchRegisterUndo } from '../state/undoStore'
import { buildLibraryUrl } from './router'

export type ResearchSchedule = 'manual' | '6h' | 'daily' | 'weekly'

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
    await request('/api/v1/research/watches', {
      method: 'POST',
      body: { ...body, enabled: true },
    })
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
    await request('/api/v1/canvas/nodes', {
      method: 'POST',
      body: {
        board_id: 'default',
        kind: 'task',
        ref_id: created.id,
        title: created.title,
        x: 160 + Math.round(Math.random() * 140),
        y: 120 + Math.round(Math.random() * 100),
        w: 260,
        h: 150,
      },
    }).catch(() => undefined)

    dispatchRegisterUndo({
      label: `${t('tasks.newTask')}: ${created.title}`,
      undo: async () => {
        await deleteTask(created.id)
        void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
      },
      redo: async () => {
        await createTask({
          title: created.title,
          priority: created.priority,
          description_md: created.description_md,
          status: created.status,
        })
        void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
      },
    })
    void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
    void qc.invalidateQueries({ queryKey: ['canvas'] })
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
    dispatchRegisterUndo({
      label: `${t('topics.newTopic')}: ${created.name}`,
      undo: async () => {
        await deleteTopic(created.id)
        void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
      },
      redo: async () => {
        await createTopic({
          name: created.name,
          description: created.description,
          color: created.color,
          status: created.status,
        })
        void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
      },
    })
    void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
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
    dispatchRegisterUndo({
      label: `${t('quickCreate.actionProject')}: ${created.title}`,
      undo: async () => {
        await deleteProject(created.id)
        void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      },
      redo: async () => {
        await createProject({
          title: created.title,
          summary: created.summary,
          stage: 'building',
        })
        void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      },
    })
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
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
  dispatchRegisterUndo({
    label: `${t('nav.newSmartFolder')}: ${created.name}`,
    undo: async () => {
      await deleteCollection(created.id)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
    },
    redo: async () => {
      await createCollection({
        name: created.name,
        kind: 'smart',
        query_expr: cleanQuery,
      })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
    },
  })
  void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
  void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
  return {
    toast: t('quickCreate.createdSmartFolderToast'),
    navigateTo: buildLibraryUrl({ q: cleanQuery }),
  }
}
