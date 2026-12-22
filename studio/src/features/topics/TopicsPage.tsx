import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FilePlus2, FolderOpen, LayoutDashboard, Pencil, Pin, Plus, Radar, Trash2 } from 'lucide-react'
import type { TopicDTO, TopicModuleDTO } from '../../api/endpoints/topics'
import { buildBuildUrl, buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { AsyncState } from '../../components/ui/AsyncState'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useUIStore } from '../../state/ui'
import { ResearchWatchModal } from './ResearchWatchModal'
import { TopicBentoCard } from './TopicBentoCard'
import { TopicsKanbanView } from './TopicsKanbanView'
import {
  loadTopicWatchCadence,
  saveTopicWatchCadence,
  type TopicWatchCadence,
} from './topicHelpers'
import { ModuleEditModal, TopicEditModal } from './TopicModals'
import { TopicModuleWorkspace } from './TopicModuleWorkspace'
import type { MoodboardAspect } from './TopicMoodboardCover'
import { useTopicsPageActions } from './useTopicsPageActions'
import { useTopicsPageData } from './useTopicsPageData'
import './atelierTopics.css'

export function TopicsPage() {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const spt = useM18SpacesT()
  const { m20t } = useM20CanvasT()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [viewKind, setViewKind] = useState<'bento' | 'kanban'>('bento')
  const [gridCols, setGridCols] = useState<'2' | '3' | '4'>('3')
  const [aspectMode, setAspectMode] = useState<MoodboardAspect>('auto')
  const [cadenceOverrides, setCadenceOverrides] = useState<Record<string, TopicWatchCadence>>({})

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

  const {
    topics,
    projects,
    assets,
    assetsById,
    projectsById,
    taskStatsByTopic,
    activeTopic,
    topicTasks,
    watchStatusByTopic,
    thumbnailsByTopic,
    isLoadingTopics,
    isError,
    isPartialError,
    error,
    refetch,
  } = useTopicsPageData(searchParams)

  const urlModuleId = searchParams.get('module')
  const urlDigestId = searchParams.get('digest')
  const topicModalOpen = topicModal.open || (!daemonReadonly && searchParams.get('new') === '1')
  const topicModalTarget = topicModal.open ? topicModal.topic : null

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
        {
          id: 'create-brief',
          label: m20t('topics.createBrief'),
          icon: <FilePlus2 className="h-3.5 w-3.5" />,
          onSelect: () =>
            void actions.handleCreateProjectBrief(topic, (pid) => navigate(buildBuildUrl(pid))),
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
  }, [actions, ctxMenu.menu.data, daemonReadonly, m20t, navigate, openTopic, st])

  return (
    <>
      {activeTopic ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {isPartialError && (
            <PartialDataNotice
              testId="topics-partial-warning"
              body={t('topics.partialData')}
              retryLabel={t('topics.retryPartialData')}
              onRetry={refetch}
            />
          )}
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
            onCreateBrief={() =>
              void actions.handleCreateProjectBrief(activeTopic, (pid) =>
                navigate(buildBuildUrl(pid)),
              )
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
        </div>
      ) : (
        <PageFrame
          testId="topics-page"
          kicker={t('nav.creator')}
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
          toolbar={
            topics.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedPill<'bento' | 'kanban'> value={viewKind} onChange={setViewKind} size="xs" ariaLabel="Topics View" options={[{ value: 'bento', label: '画廊', testId: 'topics-view-bento' }, { value: 'kanban', label: '泳道排期', testId: 'topics-view-kanban' }]} />
                  {viewKind === 'bento' && <SegmentedPill<'2' | '3' | '4'> value={gridCols} onChange={setGridCols} size="xs" ariaLabel={m20t('topics.gridColsAria')} options={[{ value: '2', label: m20t('topics.gridCols2'), testId: 'topics-cols-2' }, { value: '3', label: m20t('topics.gridCols3'), testId: 'topics-cols-3' }, { value: '4', label: m20t('topics.gridCols4'), testId: 'topics-cols-4' }]} />}
                </div>
                {viewKind === 'bento' && <SegmentedPill<MoodboardAspect> value={aspectMode} onChange={setAspectMode} size="xs" ariaLabel={m20t('topics.aspectAria')} options={[{ value: 'square', label: m20t('topics.aspectSquare'), testId: 'topics-aspect-square' }, { value: 'wide', label: m20t('topics.aspectWide'), testId: 'topics-aspect-wide' }, { value: 'auto', label: m20t('topics.aspectAuto'), testId: 'topics-aspect-auto' }]} />}
              </div>
            ) : undefined
          }
        >
          <AsyncState
            isLoading={isLoadingTopics}
            error={isError ? error : undefined}
            onRetry={refetch}
          >
          {isPartialError && (
            <PartialDataNotice
              testId="topics-partial-warning"
              body={t('topics.partialData')}
              retryLabel={t('topics.retryPartialData')}
              onRetry={refetch}
            />
          )}
          {topics.length === 0 ? (
            <EmptyState
              variant="region"
              testId="topics-empty-state"
              icon={<LayoutDashboard className="h-4 w-4" />}
              title={t('topics.emptyTopics')}
              body={spt('topicsEmptyBody')}
              action={
                daemonReadonly
                  ? undefined
                  : {
                      label: spt('topicsNewFirst'),
                      onClick: () => setTopicModal({ open: true, topic: null }),
                      variant: 'secondary',
                    }
              }
            />
          ) : viewKind === 'kanban' ? (
            <TopicsKanbanView
              topics={topics}
              taskStatsByTopic={new Map(Array.from(taskStatsByTopic.entries()).map(([k, v]) => [k, { total: v.total, done: Math.max(0, v.total - v.open) }]))}
              readOnly={daemonReadonly}
              onOpenTopic={openTopic}
              onCreateTopic={() => setTopicModal({ open: true, topic: null })}
            />
          ) : (
            <div className="@container">
              <div
                data-testid="topics-bento-grid"
                data-grid-cols={gridCols}
                data-aspect-mode={aspectMode}
                className={`grid grid-cols-1 gap-4 @lg:grid-cols-2 ${
                  gridCols === '2'
                    ? ''
                    : gridCols === '4'
                      ? '@min-[780px]:grid-cols-3 @min-[1050px]:grid-cols-4'
                      : '@min-[780px]:grid-cols-3'
                }`}
              >
                {topics.map((topic) => {
                  const stats = taskStatsByTopic.get(topic.id)
                  const openCount = stats?.open ?? topic.open_task_count ?? 0
                  const totalCount = stats?.total ?? topic.total_task_count ?? 0
                  const cadence = cadenceOverrides[topic.id] ?? loadTopicWatchCadence(topic.id)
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
                      thumbnails={thumbnailsByTopic.get(topic.id)}
                      watchStatus={watchStatusByTopic.get(topic.id) ?? null}
                      aspectMode={aspectMode}
                      watchCadence={cadence}
                      onChangeCadence={(next) => {
                        saveTopicWatchCadence(topic.id, next)
                        setCadenceOverrides((prev) => ({ ...prev, [topic.id]: next }))
                        const label =
                          next === 'realtime'
                            ? m20t('topics.cadenceRealtime')
                            : next === 'daily'
                              ? m20t('topics.cadenceDaily')
                              : m20t('topics.cadenceWeekly')
                        pushToast({
                          tone: 'success',
                          title: m20t('topics.cadenceUpdatedToast', { cadence: label }),
                        })
                      }}
                    />
                  )
                })}
              </div>
            </div>
          )}
          </AsyncState>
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
