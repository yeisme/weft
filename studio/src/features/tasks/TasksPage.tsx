import { useQuery } from '@tanstack/react-query'
import { identityQuery } from '../../api/endpoints/auth'
import { runtimeQuery } from '../../api/endpoints/sync'
import { ProjectFilter, TaskBoardControls } from './TaskBoardControls'
import { useTaskBoard } from './useTaskBoard'
import { manualOrder, matchesTaskFilters, useTaskBoardPreferences } from './taskBoardPreferences'
import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { TaskDTO, TaskStatus } from '../../api/endpoints/tasks'
import { useInspectorHost } from '../../app/InspectorSelection'
import { buildBuildUrl, buildLibraryUrl } from '../../app/router'
import { AsyncState } from '../../components/ui/AsyncState'
import { PageFrame } from '../../components/ui/PageFrame'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useUIStore } from '../../state/ui'
import { resolveCanvasBoardMeta } from './CanvasBoardSelector'
import { SpatialCanvas } from './SpatialCanvas'
import { TaskDetailModal } from './TaskDetailModal'
import { sortTasksForDisplay } from './taskHelpers'
import { TaskListView } from './TaskListView'
import { TasksChecklistToolbar } from './TasksChecklistToolbar'
import { TasksKanbanView } from './TasksKanbanView'
import { TasksPageHeaderActions, type TasksViewMode } from './TasksPageHeaderActions'
import { TasksSwimlaneView } from './TasksSwimlaneView'
import { TasksTimelineView } from './TasksTimelineView'
import {
  persistTasksViewMode,
  resolveInitialTasksViewMode,
  useTasksPageActions,
} from './useTasksPageActions'
import { useTasksPageData } from './useTasksPageData'
import './atelierTasks.css'

export function TasksPage() {
  const identity = useQuery({ ...identityQuery, retry: false })
  const workspace = identity.data?.workspace?.id
  const runtime = useQuery({ ...runtimeQuery, enabled: !identity.isPending && !workspace, retry: false })
  const device = identity.data?.device_id || runtime.data?.device_id
  const scope = workspace || device ? ':' + location.origin + ':' + (workspace || device) : ''
  return <AsyncState isLoading={identity.isPending || (!workspace && !device && runtime.isPending)}>
    <ScopedTasksPage key={scope} scope={scope}/>
  </AsyncState>
}

function ScopedTasksPage({ scope }: { scope: string }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const runningTaskId = useUIStore((s) => s.dispatchingTaskId)

  const [viewMode, setViewMode] = useState<TasksViewMode>(() =>
    resolveInitialTasksViewMode(searchParams, scope),
  )
  const settings = useTaskBoardPreferences(scope)
  const { prefs, change } = settings
  const { priority: priorityFilter, topic: topicFilter, project, assignee: assigneeFilter } = prefs
  const isBoard = viewMode === 'kanban' || viewMode === 'swimlane'
  const [search, setSearch] = useState('')
  const [activeBoardNodeCount, setActiveBoardNodeCount] = useState<number | undefined>(undefined)
  const [boardHydrating, setBoardHydrating] = useState(false)
  const [modalState, setModalState] = useState<{
    open: boolean
    task: TaskDTO | null
    initialStatus: TaskStatus
  }>({ open: false, task: null, initialStatus: 'todo' })

  const [hydratedAttemptedSet] = useState<Set<string>>(() => new Set())
  const {
    allTasks,
    topics,
    projects,
    boards,
    agents,
    assets,
    digests,
    isLoading,
    isError,
    isPartialError,
    error,
    refetch,
  } = useTasksPageData()

  const activeBoardId = searchParams.get('board')?.trim() || 'default'
  const activeBoardMeta = useMemo(
    () => resolveCanvasBoardMeta(activeBoardId, topics, st('canvas.boardDefault'), projects),
    [activeBoardId, projects, st, topics],
  )

  const handleChangeViewMode = useCallback(
    (nextMode: TasksViewMode) => {
      setViewMode(nextMode)
      persistTasksViewMode(nextMode, scope)
      if (searchParams.has('view')) {
        const next = new URLSearchParams(searchParams)
        if (nextMode === 'canvas') next.delete('view')
        else next.set('view', nextMode)
        setSearchParams(next, { replace: true })
      }
    },
    [scope, searchParams, setSearchParams],
  )

  const handleSelectBoard = useCallback(
    (nextBoardId: string) => {
      const normalized = nextBoardId.trim() || 'default'
      handleChangeViewMode('canvas')
      setActiveBoardNodeCount(undefined)
      const next = new URLSearchParams(searchParams)
      if (normalized === 'default') next.delete('board')
      else next.set('board', normalized)
      next.delete('node')
      setSearchParams(next, { replace: true })
    },
    [handleChangeViewMode, searchParams, setSearchParams],
  )

  const deepLinkTaskId = searchParams.get('task')
  const deepLinkNodeId = searchParams.get('node')
  const urlNewModal = !daemonReadonly && searchParams.get('new') === '1'
  const deepLinkedTask = useMemo(
    () => (deepLinkTaskId ? allTasks.find((item) => item.id === deepLinkTaskId) ?? null : null),
    [allTasks, deepLinkTaskId],
  )

  const activeModalOpen = modalState.open || Boolean(deepLinkedTask) || urlNewModal
  const activeModalTask = modalState.open ? modalState.task : deepLinkedTask

  const topicLookup = useMemo(() => {
    const tMap = new Map<string, { name: string; color?: string }>()
    for (const tp of topics) tMap.set(tp.id, { name: tp.name, color: tp.color })
    return tMap
  }, [topics])

  const filteredTasks = useMemo(() => {
    const list = allTasks.filter(item => matchesTaskFilters(item, prefs, search))
    return isBoard && prefs.manual ? list.sort(manualOrder) : sortTasksForDisplay(list)
  }, [allTasks, prefs, search, isBoard])

  const openCount = useMemo(() => allTasks.filter((i) => i.status !== 'done').length, [allTasks])
  const doneCount = allTasks.length - openCount

  const closeModal = () => {
    setModalState({ open: false, task: null, initialStatus: 'todo' })
    if (searchParams.has('task') || searchParams.has('new')) {
      const next = new URLSearchParams(searchParams)
      next.delete('task')
      next.delete('new')
      setSearchParams(next, { replace: true })
    }
  }

  const {
    invalidate,
    handleCreate,
    handleUpdate,
    handleDelete,
    handlePatchTask,
    handleToggleDone,
    handleMoveStatus,
    stageTask,
  } = useTasksPageActions({
    activeBoardId,
    viewMode,
    allTasksCount: allTasks.length,
    matchesFilters: task => matchesTaskFilters(task, prefs, search),
    topics,
    assets,
    readOnly: daemonReadonly,
  })

  const inspector = useInspectorHost()
  const board = useTaskBoard(settings, allTasks, filteredTasks, daemonReadonly, invalidate)
  const filtered = !!search.trim() || [priorityFilter, topicFilter, assigneeFilter, project].some(v => v !== 'all')
  const quickDefaults = {
    priority: priorityFilter === 'all' ? 'p2' as const : priorityFilter,
    assignee_kind: assigneeFilter === 'all' ? 'user' as const : assigneeFilter,
    topic_id: topicFilter === 'all' ? undefined : topicFilter,
    project_id: project === 'all' ? undefined : project,
  }

  const openTaskModal = (task: TaskDTO) => {
    if (!inspector) {
      setModalState({ open: true, task, initialStatus: task.status })
      return
    }
    const next = new URLSearchParams(searchParams)
    next.set('task', task.id)
    next.delete('new')
    setSearchParams(next)
    const state = useUIStore.getState()
    state.setInspectorTab(state.agentLocked ? 'ai' : 'details')
  }

  return (
    <PageFrame
      compact
      testId="tasks-page"
      title={
        <span className="inline-flex items-center gap-2">
          <span className="md:sr-only">{t('tasks.title')}</span>
          <span className="hidden text-xs font-medium tabular-nums text-[var(--ink-2)] sm:inline-flex">
            {t('tasks.openCountSummary', { open: openCount, done: doneCount })}
          </span>
        </span>
      }
      noPadding={viewMode === 'canvas'}
      scrollBody={viewMode !== 'canvas'}
      bottomClearance={viewMode !== 'canvas'}
      actions={
        <TasksPageHeaderActions
          activeBoardId={activeBoardId}
          activeBoardMeta={activeBoardMeta}
          activeBoardNodeCount={activeBoardNodeCount}
          boards={boards}
          topics={topics}
          projects={projects}
          readOnly={daemonReadonly}
          hydrating={boardHydrating}
          viewMode={viewMode}
          openCount={openCount}
          onSelectBoard={handleSelectBoard}
          onChangeViewMode={handleChangeViewMode}
          onJumpTopic={(tid) => navigate(`/topics?topic=${encodeURIComponent(tid)}`)}
          onJumpProject={(pid) => navigate(buildBuildUrl(pid))}
          onNewTask={() => setModalState({ open: true, task: null, initialStatus: 'todo' })}
        />
      }
    >
      <AsyncState
        isLoading={isLoading}
        error={isError ? error : undefined}
        onRetry={refetch}
        className="flex min-h-0 flex-1 flex-col"
      >
        {isPartialError && (
          <PartialDataNotice
            testId="tasks-partial-warning"
            body={t('tasks.partialData')}
            retryLabel={t('tasks.retryPartialData')}
            onRetry={refetch}
          />
        )}

        {viewMode !== 'canvas' && (
          <TasksChecklistToolbar
              filtered={filtered}
              search={search}
              priorityFilter={priorityFilter}
              topicFilter={topicFilter}
              assigneeFilter={assigneeFilter}
              topics={topics}
              onSearchChange={setSearch}
              onPriorityChange={priority => change({ priority })}
              onTopicChange={topic => change({ topic })}
              onAssigneeChange={assignee => change({ assignee })}
          >
            <ProjectFilter projects={projects} project={project} onChange={project => change({ project })}/>
            {filtered && <button className="text-xs text-[var(--signal)]" type="button" onClick={() => {
              setSearch('')
              change({ priority: 'all', assignee: 'all', topic: 'all', project: 'all' })
            }}>
              {filteredTasks.length === 0 && (zh ? '无匹配 · ' : 'No matches · ')}
              {zh ? '清除筛选' : 'Clear filters'} ({filteredTasks.length}/{allTasks.length})
            </button>}
            {isBoard && <TaskBoardControls board={board} agents={agents} tasks={filteredTasks} readOnly={daemonReadonly}/>}
          </TasksChecklistToolbar>
        )}

        {viewMode === 'canvas' ? (
          <SpatialCanvas
            key={activeBoardId}
            boardId={activeBoardId}
            boardTitle={activeBoardMeta.label}
            focusNodeId={deepLinkNodeId}
            taskDetailOpen={activeModalOpen}
            onClearTaskDetail={closeModal}
            hydratedAttemptedSet={hydratedAttemptedSet}
            tasks={allTasks}
            topics={topics}
            assets={assets}
            digests={digests}
            readOnly={daemonReadonly}
            runningTaskId={runningTaskId}
            onToggleTaskDone={(task) => void handleToggleDone(task)}
            onRunAgent={stageTask}
            onOpenTask={openTaskModal}
            onOpenAsset={(aid) => navigate(buildLibraryUrl({ asset: aid }))}
            onOpenTopic={(tid) => navigate(`/topics?topic=${encodeURIComponent(tid)}`)}
            onExportedProject={(pid) => navigate(`/build?project=${encodeURIComponent(pid)}`)}
            onBoardNodeCountChange={setActiveBoardNodeCount}
            onHydratingChange={setBoardHydrating}
          />
        ) : viewMode === 'timeline' ? (
          <TasksTimelineView
            tasks={filteredTasks}
            topicLookup={topicLookup}
            readOnly={daemonReadonly}
            runningTaskId={runningTaskId}
            onSelectTask={openTaskModal}
            onToggleDone={(task) => void handleToggleDone(task)}
            onPatchTask={(task, patch) => void handlePatchTask(task, patch)}
            onStageDispatch={stageTask}
            onCreateTask={handleCreate}
            onSwitchChecklist={() => handleChangeViewMode('checklist')}
          />
        ) : viewMode === 'kanban' ? (
          <TasksKanbanView
            board={board}
            tasks={filteredTasks}
            topicLookup={topicLookup}
            readOnly={daemonReadonly}
            runningTaskId={runningTaskId}
            onSelectTask={openTaskModal}
            onMoveStatus={(task, next) => void handleMoveStatus(task, next)}
            onStageDispatch={stageTask}
            onQuickAddTask={(title, status) =>
              handleCreate({ title, status, ...quickDefaults })
            }
          />
        ) : viewMode === 'swimlane' ? (
          <TasksSwimlaneView
            board={board}
            projects={projects}
            quickDefaults={quickDefaults}
            tasks={filteredTasks}
            topics={topics}
            topicLookup={topicLookup}
            readOnly={daemonReadonly}
            runningTaskId={runningTaskId}
            onSelectTask={openTaskModal}
            onPatchTask={(task, patch) => void handlePatchTask(task, patch)}
            onStageDispatch={stageTask}
            onQuickAddTask={handleCreate}
          />
        ) : (
          <TaskListView
            testId="tasks-compact-checklist"
            tasks={filteredTasks}
            emptyText={t('tasks.emptyAll')}
            topicLookup={topicLookup}
            readOnly={daemonReadonly}
            runningTaskId={runningTaskId}
            onSelectTask={openTaskModal}
            onToggleDone={(task) => void handleToggleDone(task)}
            onMoveStatus={(task, next) => void handleMoveStatus(task, next)}
            onStageDispatch={stageTask}
            onQuickAddTask={async (title) => {
              await handleCreate({ title, status: 'todo', ...quickDefaults })
            }}
          />
        )}

        {activeModalOpen && (
          <TaskDetailModal
            key={activeModalTask ? activeModalTask.id : `new-${modalState.initialStatus}`}
            open={activeModalOpen}
            task={activeModalTask}
            projects={projects}
            assets={assets}
            initialStatus={modalState.initialStatus}
            topics={topics}
            agents={agents}
            readOnly={daemonReadonly}
            runningAgent={Boolean(activeModalTask && runningTaskId === activeModalTask.id)}
            onClose={closeModal}
            onCreate={handleCreate}
            onUpdate={handleUpdate}
            onDelete={handleDelete}
            onStageDispatch={stageTask}
            onOpenProject={(pid) => navigate(buildBuildUrl(pid))}
          />
        )}
      </AsyncState>
    </PageFrame>
  )
}
