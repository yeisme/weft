import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { listProjects } from '../../api/endpoints/projects'
import {
  createTask,
  listTasks,
  tasksQueryKeys,
  updateTask,
  type TaskDTO,
} from '../../api/endpoints/tasks'
import {
  createTopic,
  createTopicModule,
  deleteTopic,
  deleteTopicModule,
  listTopics,
  topicsQueryKeys,
  updateTopic,
  updateTopicModule,
  type CreateTopicModuleRequest,
  type CreateTopicRequest,
  type TopicDTO,
  type TopicModuleDTO,
  type UpdateTopicModuleRequest,
  type UpdateTopicRequest,
} from '../../api/endpoints/topics'
import { listAssets } from '../../api/endpoints/vault'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { buildBuildUrl, buildLibraryUrl } from '../../app/router'
import { MENTION_CANDIDATES_QUERY_KEY } from '../../components/markdown/mentionSources'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { TopicBentoCard } from './TopicBentoCard'
import { ModuleEditModal, TopicEditModal } from './TopicModals'
import { TopicModuleWorkspace } from './TopicModuleWorkspace'

export function TopicsPage() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [topicModal, setTopicModal] = useState<{ open: boolean; topic: TopicDTO | null }>({
    open: false,
    topic: null,
  })
  const [moduleModal, setModuleModal] = useState<{ open: boolean; module: TopicModuleDTO | null }>({
    open: false,
    module: null,
  })

  const topicsQuery = useQuery({
    queryKey: topicsQueryKeys.all,
    queryFn: ({ signal }) => listTopics(signal),
  })
  const tasksQuery = useQuery({
    queryKey: tasksQueryKeys.all,
    queryFn: ({ signal }) => listTasks(undefined, signal),
    staleTime: 15_000,
  })
  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
    staleTime: 20_000,
  })
  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ limit: 48 }),
    queryFn: ({ signal }) => listAssets({ limit: 48 }, signal),
    staleTime: 30_000,
  })

  const topics = useMemo(() => topicsQuery.data?.items ?? [], [topicsQuery.data?.items])
  const allTasks = useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data?.items])
  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data?.items])
  const assets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])

  const urlTopicId = searchParams.get('topic')
  const urlModuleId = searchParams.get('module')
  const topicModalOpen = topicModal.open || (!daemonReadonly && searchParams.get('new') === '1')
  const topicModalTarget = topicModal.open ? topicModal.topic : null

  const activeTopic = useMemo(() => {
    if (urlTopicId) {
      const found = topics.find((tp) => tp.id === urlTopicId)
      if (found) return found
    }
    if (urlModuleId) {
      return topics.find((tp) => (tp.modules ?? []).some((m) => m.id === urlModuleId)) ?? null
    }
    return null
  }, [topics, urlModuleId, urlTopicId])

  const assetsById = useMemo(() => {
    const map = new Map<string, AssetDTO>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const projectsById = useMemo(() => {
    const map = new Map<string, CreatorProjectDTO>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  const taskStatsByTopic = useMemo(() => {
    const map = new Map<string, { open: number; total: number }>()
    for (const tk of allTasks) {
      if (!tk.topic_id) continue
      const cur = map.get(tk.topic_id) ?? { open: 0, total: 0 }
      cur.total += 1
      if (tk.status !== 'done') cur.open += 1
      map.set(tk.topic_id, cur)
    }
    return map
  }, [allTasks])

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
    void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
    void qc.invalidateQueries({ queryKey: ['tagEntities'] })
    void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
  }

  const openTopic = (topicId: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('topic', topicId)
    next.delete('module')
    next.delete('new')
    setSearchParams(next, { replace: true })
  }

  const closeTopic = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('topic')
    next.delete('module')
    setSearchParams(next, { replace: true })
  }

  const handleCreateTopic = async (payload: CreateTopicRequest) => {
    await createTopic(payload)
    invalidate()
    pushToast({ tone: 'success', title: t('topics.createdToast') })
  }

  const handleUpdateTopic = async (id: string, payload: UpdateTopicRequest) => {
    await updateTopic(id, payload)
    invalidate()
    pushToast({ tone: 'success', title: t('topics.updatedToast') })
  }

  const handleDeleteTopic = async (id: string) => {
    await deleteTopic(id)
    if (activeTopic?.id === id) closeTopic()
    invalidate()
    pushToast({ tone: 'success', title: t('topics.deletedToast') })
  }

  const handleCreateModule = async (payload: CreateTopicModuleRequest) => {
    if (!activeTopic) return
    await createTopicModule(activeTopic.id, payload)
    invalidate()
    pushToast({ tone: 'success', title: t('topics.moduleCreatedToast') })
  }

  const handleUpdateModule = async (moduleId: string, payload: UpdateTopicModuleRequest) => {
    await updateTopicModule(moduleId, payload)
    invalidate()
    pushToast({ tone: 'success', title: t('topics.moduleUpdatedToast') })
  }

  const handleDeleteModule = async (moduleId: string) => {
    await deleteTopicModule(moduleId)
    invalidate()
    pushToast({ tone: 'success', title: t('topics.moduleDeletedToast') })
  }

  const handleToggleTask = async (task: TaskDTO) => {
    if (daemonReadonly) return
    await updateTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' })
    invalidate()
  }

  const handleQuickAddTask = async (moduleId: string, title: string) => {
    if (!activeTopic || daemonReadonly) return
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
  }

  const topicTasks = useMemo(
    () => (activeTopic ? allTasks.filter((tk) => tk.topic_id === activeTopic.id) : []),
    [activeTopic, allTasks],
  )

  return (
    <>
      {activeTopic ? (
        <TopicModuleWorkspace
          topic={activeTopic}
          tasks={topicTasks}
          assetsById={assetsById}
          projectsById={projectsById}
          highlightedModuleId={urlModuleId}
          readOnly={daemonReadonly}
          onBack={closeTopic}
          onEditTopic={() => setTopicModal({ open: true, topic: activeTopic })}
          onNewModule={() => setModuleModal({ open: true, module: null })}
          onEditModule={(mod) => setModuleModal({ open: true, module: mod })}
          onToggleTask={handleToggleTask}
          onQuickAddTask={handleQuickAddTask}
          onOpenAsset={(aid) => navigate(buildLibraryUrl({ asset: aid }))}
          onOpenProject={(pid) => navigate(buildBuildUrl(pid))}
          onOpenTask={(tid) => navigate(`/tasks?task=${encodeURIComponent(tid)}`)}
        />
      ) : (
        <PageFrame
          testId="topics-page"
          title={t('topics.title')}
          subtitle={t('topics.subtitle')}
          bottomClearance
          actions={
            !daemonReadonly ? (
              <Button
                size="sm"
                variant="primary"
                data-testid="topics-new-btn"
                onClick={() => setTopicModal({ open: true, topic: null })}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('topics.newTopic')}</span>
              </Button>
            ) : undefined
          }
        >
          {topics.length === 0 ? (
            <div className="mx-auto my-12 max-w-md rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-6 text-center weft-card">
              <p className="text-xs leading-relaxed text-[var(--ink-2)]">
                {t('topics.emptyTopics')}
              </p>
              {!daemonReadonly && (
                <div className="mt-4">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setTopicModal({ open: true, topic: null })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('topics.newTopic')}</span>
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div
              data-testid="topics-bento-grid"
              className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
            >
              {topics.map((topic) => {
                const stats = taskStatsByTopic.get(topic.id)
                const openCount = stats?.open ?? topic.open_task_count ?? 0
                const totalCount = stats?.total ?? topic.total_task_count ?? 0
                return (
                  <TopicBentoCard
                    key={topic.id}
                    topic={topic}
                    openTaskCount={openCount}
                    totalTaskCount={totalCount}
                    readOnly={daemonReadonly}
                    onOpen={() => openTopic(topic.id)}
                    onEdit={() => setTopicModal({ open: true, topic })}
                  />
                )
              })}
            </div>
          )}
        </PageFrame>
      )}

      {topicModalOpen && (
        <TopicEditModal
          key={topicModalTarget ? topicModalTarget.id : 'new-topic'}
          open={topicModalOpen}
          topic={topicModalTarget}
          readOnly={daemonReadonly}
          onClose={() => {
            setTopicModal({ open: false, topic: null })
            if (searchParams.has('new')) {
              const next = new URLSearchParams(searchParams)
              next.delete('new')
              setSearchParams(next, { replace: true })
            }
          }}
          onCreate={handleCreateTopic}
          onUpdate={handleUpdateTopic}
          onDelete={handleDeleteTopic}
        />
      )}

      {moduleModal.open && activeTopic && (
        <ModuleEditModal
          key={moduleModal.module ? moduleModal.module.id : 'new-module'}
          open={moduleModal.open}
          module={moduleModal.module}
          projects={projects}
          assets={assets}
          readOnly={daemonReadonly}
          onClose={() => setModuleModal({ open: false, module: null })}
          onCreate={handleCreateModule}
          onUpdate={handleUpdateModule}
          onDelete={handleDeleteModule}
        />
      )}
    </>
  )
}
