import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FolderOpen, LayoutDashboard, Pencil, Pin, Plus, Radar, Trash2 } from 'lucide-react'
import { listProjects } from '../../api/endpoints/projects'
import { listTasks, tasksQueryKeys } from '../../api/endpoints/tasks'
import {
  listTopics,
  topicsQueryKeys,
  type TopicDTO,
  type TopicModuleDTO,
} from '../../api/endpoints/topics'
import { listAssets } from '../../api/endpoints/vault'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { buildBuildUrl, buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ResearchWatchModal } from './ResearchWatchModal'
import { TopicBentoCard } from './TopicBentoCard'
import { ModuleEditModal, TopicEditModal } from './TopicModals'
import { TopicModuleWorkspace } from './TopicModuleWorkspace'
import { useTopicsPageActions } from './useTopicsPageActions'

export function TopicsPage() {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const [topicModal, setTopicModal] = useState<{ open: boolean; topic: TopicDTO | null }>({
    open: false,
    topic: null,
  })
  const [moduleModal, setModuleModal] = useState<{ open: boolean; module: TopicModuleDTO | null }>({
    open: false,
    module: null,
  })
  const [watchTargetTopic, setWatchTargetTopic] = useState<TopicDTO | null>(null)
  const ctxMenu = useContextMenu<TopicDTO>()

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
  const urlDigestId = searchParams.get('digest')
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

  const assetsById = useMemo(() => new Map<string, AssetDTO>(assets.map((a) => [a.id, a])), [assets])
  const projectsById = useMemo(
    () => new Map<string, CreatorProjectDTO>(projects.map((p) => [p.id, p])),
    [projects],
  )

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

  const openTopic = useCallback(
    (topicId: string) => {
      const next = new URLSearchParams(searchParams)
      next.set('topic', topicId)
      next.delete('module')
      next.delete('new')
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  const closeTopic = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('topic')
    next.delete('module')
    next.delete('digest')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const actions = useTopicsPageActions(activeTopic, closeTopic)

  const topicTasks = useMemo(
    () => (activeTopic ? allTasks.filter((tk) => tk.topic_id === activeTopic.id) : []),
    [activeTopic, allTasks],
  )

  const contextItems = useMemo<ContextMenuItem[]>(() => {
    const topic = ctxMenu.menu.data
    if (!topic) return []
    const items: ContextMenuItem[] = [
      {
        id: 'open-topic',
        label: st('ctx.openTopic'),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => openTopic(topic.id),
      },
      {
        id: 'open-topic-canvas',
        label: st('ctx.openTopicCanvas'),
        icon: <LayoutDashboard className="h-3.5 w-3.5" />,
        onSelect: () => navigate(`/tasks?board=topic:${encodeURIComponent(topic.id)}`),
      },
    ]
    if (!daemonReadonly) {
      items.push(
        {
          id: 'edit-topic',
          label: st('ctx.editTopic'),
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () => setTopicModal({ open: true, topic }),
        },
        {
          id: 'topic-watch',
          label: st('ctx.topicWatch'),
          icon: <Radar className="h-3.5 w-3.5" />,
          onSelect: () => setWatchTargetTopic(topic),
        },
        {
          id: 'pin-canvas',
          label: st('ctx.addTopicToCanvas'),
          icon: <Pin className="h-3.5 w-3.5" />,
          onSelect: () => void actions.handlePinTopicToCanvas(topic),
        },
        { id: 'div-del', divider: true },
        {
          id: 'delete-topic',
          label: st('ctx.deleteTopic'),
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => void actions.handleDeleteTopic(topic.id),
        },
      )
    }
    return items
  }, [actions, ctxMenu.menu.data, daemonReadonly, navigate, openTopic, st])

  return (
    <>
      {activeTopic ? (
        <TopicModuleWorkspace
          topic={activeTopic}
          tasks={topicTasks}
          assetsById={assetsById}
          projectsById={projectsById}
          highlightedModuleId={urlModuleId}
          highlightedDigestId={urlDigestId}
          readOnly={daemonReadonly}
          onBack={closeTopic}
          onOpenSpatialCanvas={() =>
            navigate(`/tasks?board=topic:${encodeURIComponent(activeTopic.id)}`)
          }
          onEditTopic={() => setTopicModal({ open: true, topic: activeTopic })}
          onNewModule={() => setModuleModal({ open: true, module: null })}
          onEditModule={(mod) => setModuleModal({ open: true, module: mod })}
          onToggleTask={actions.handleToggleTask}
          onQuickAddTask={actions.handleQuickAddTask}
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
              <p className="text-xs leading-relaxed text-[var(--ink-2)]">{t('topics.emptyTopics')}</p>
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
                    onOpenCanvas={() =>
                      navigate(`/tasks?board=topic:${encodeURIComponent(topic.id)}`)
                    }
                    onEdit={() => setTopicModal({ open: true, topic })}
                    onOpenResearch={() => setWatchTargetTopic(topic)}
                    onContextMenu={(e) => ctxMenu.openMenu(e, topic)}
                  />
                )
              })}
            </div>
          )}
        </PageFrame>
      )}

      <ContextMenu
        open={ctxMenu.menu.open}
        x={ctxMenu.menu.x}
        y={ctxMenu.menu.y}
        items={contextItems}
        onClose={ctxMenu.closeMenu}
        ariaLabel={st('ctx.menuAria')}
        testId="topic-context-menu"
      />

      {watchTargetTopic && (
        <ResearchWatchModal
          key={`watch-topic-${watchTargetTopic.id}`}
          open
          targetKind="topic"
          targetId={watchTargetTopic.id}
          defaultName={watchTargetTopic.name}
          readOnly={daemonReadonly}
          onClose={() => setWatchTargetTopic(null)}
        />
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
          onCreate={actions.handleCreateTopic}
          onUpdate={actions.handleUpdateTopic}
          onDelete={actions.handleDeleteTopic}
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
          onCreate={actions.handleCreateModule}
          onUpdate={actions.handleUpdateModule}
          onDelete={actions.handleDeleteModule}
        />
      )}
    </>
  )
}
