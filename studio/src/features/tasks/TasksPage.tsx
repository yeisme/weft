import { useCallback, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { canvasQueryKeys, createCanvasNode } from '../../api/endpoints/canvas'
import {
  createTask,
  deleteTask,
  tasksQueryKeys,
  updateTask,
  type CreateTaskRequest,
  type TaskDTO,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskRequest,
} from '../../api/endpoints/tasks'
import { topicsQueryKeys } from '../../api/endpoints/topics'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { buildBuildUrl, buildLibraryUrl } from '../../app/router'
import { MENTION_CANDIDATES_QUERY_KEY } from '../../components/markdown/mentionSources'
import { AsyncState } from '../../components/ui/AsyncState'
import { PageFrame } from '../../components/ui/PageFrame'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { splitEntityText } from '../ai/agentEntities'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useUIStore } from '../../state/ui'
import { resolveCanvasBoardMeta } from './CanvasBoardSelector'
import { SpatialCanvas } from './SpatialCanvas'
import { TaskDetailModal } from './TaskDetailModal'
import { sortTasksForDisplay } from './taskHelpers'
import { TaskListView } from './TaskListView'
import { TasksKanbanView } from './TasksKanbanView'
import {
  TasksChecklistToolbar,
  type TasksAssigneeFilter,
} from './TasksChecklistToolbar'
import { TasksPageHeaderActions, type TasksViewMode } from './TasksPageHeaderActions'
import { useTasksPageData } from './useTasksPageData'

export function TasksPage() {
  const { locale, t } = useI18n()
  const { st } = useM13SpatialT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const stageTaskDispatch = useUIStore((s) => s.stageTaskDispatch)
  const runningTaskId = useUIStore((s) => s.dispatchingTaskId)

  const [viewMode, setViewMode] = useState<TasksViewMode>('canvas')
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>('all')
  const [topicFilter, setTopicFilter] = useState<string>('all')
  const [assigneeFilter, setAssigneeFilter] = useState<TasksAssigneeFilter>('all')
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

  const handleSelectBoard = useCallback(
    (nextBoardId: string) => {
      const normalized = nextBoardId.trim() || 'default'
      setViewMode('canvas')
      setActiveBoardNodeCount(undefined)
      const next = new URLSearchParams(searchParams)
      if (normalized === 'default') next.delete('board')
      else next.set('board', normalized)
      next.delete('node')
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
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
    const q = search.trim().toLowerCase()
    const list = allTasks.filter((item) => {
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false
      if (topicFilter !== 'all' && item.topic_id !== topicFilter) return false
      if (assigneeFilter !== 'all' && item.assignee_kind !== assigneeFilter) return false
      if (q) {
        const hay = `${item.title} ${item.description_md ?? ''} ${(item.tags ?? []).join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    return sortTasksForDisplay(list)
  }, [allTasks, assigneeFilter, priorityFilter, search, topicFilter])

  const openCount = useMemo(() => allTasks.filter((i) => i.status !== 'done').length, [allTasks])
  const doneCount = allTasks.length - openCount

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
    void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
    void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(activeBoardId) })
    void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
    void qc.invalidateQueries({ queryKey: ['tagEntities'] })
    void qc.invalidateQueries({ queryKey: MENTION_CANDIDATES_QUERY_KEY })
  }

  const closeModal = () => {
    setModalState({ open: false, task: null, initialStatus: 'todo' })
    if (searchParams.has('task') || searchParams.has('new')) {
      const next = new URLSearchParams(searchParams)
      next.delete('task')
      next.delete('new')
      setSearchParams(next, { replace: true })
    }
  }

  const handleCreate = async (payload: CreateTaskRequest) => {
    const created = await createTask(payload)
    if (viewMode === 'canvas') {
      await createCanvasNode({
        board_id: activeBoardId,
        kind: 'task',
        ref_id: created.id,
        title: created.title,
        body_md: created.description_md || '',
        x: 120 + (allTasks.length % 4) * 72,
        y: 100 + (allTasks.length % 3) * 64,
        w: 268,
        h: 146,
      }).catch(() => {})
    }
    invalidate()
    pushToast({ tone: 'success', title: t('tasks.createdToast') })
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

  const handleToggleDone = async (task: TaskDTO) => {
    if (daemonReadonly) return
    try {
      await updateTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' })
      invalidate()
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleMoveStatus = async (task: TaskDTO, nextStatus: TaskStatus) => {
    if (daemonReadonly || task.status === nextStatus) return
    try {
      await updateTask(task.id, { status: nextStatus })
      invalidate()
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const stageTask = (task: TaskDTO) => {
    if (daemonReadonly) return
    const topic = topics.find((item) => item.id === task.topic_id)
    const title = splitEntityText(task.title).map((part) => typeof part === 'string' ? part : part.title).join('')
    stageTaskDispatch({
      taskId: task.id, taskTitle: title, priority: task.priority,
      topicName: topic?.name, moduleName: topic?.modules?.find((m) => m.id === task.module_id)?.name,
      prompt: agentCopy(locale, task.asset_ids?.length ? 'promptWithAssets' : 'prompt', { title }),
      attachedAssets: (task.asset_ids ?? []).map((id) => {
        const asset = assets.find((a) => a.id === id)
        return { id, title: asset?.title || id, thumbUrl: asset?.thumb_url || (asset?.blob?.media_kind === 'image' ? resolveAssetMediaUrl(id, 'thumb256') : undefined) }
      }),
      agentId: task.assignee_agent_id,
    })
  }

  return (
    <PageFrame
      testId="tasks-page"
      title={t('tasks.title')}
      subtitle={`${st('canvas.subtitle')} · ${t('tasks.openCountSummary', { open: openCount, done: doneCount })}`}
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
          onChangeViewMode={setViewMode}
          onJumpTopic={(tid) => navigate(`/topics?topic=${encodeURIComponent(tid)}`)}
          onJumpProject={(pid) => navigate(buildBuildUrl(pid))}
          onNewTask={() => setModalState({ open: true, task: null, initialStatus: 'todo' })}
        />
      }
      toolbar={
        viewMode !== 'canvas' ? (
          <TasksChecklistToolbar
            search={search}
            priorityFilter={priorityFilter}
            topicFilter={topicFilter}
            assigneeFilter={assigneeFilter}
            topics={topics}
            onSearchChange={setSearch}
            onPriorityChange={setPriorityFilter}
            onTopicChange={setTopicFilter}
            onAssigneeChange={setAssigneeFilter}
          />
        ) : undefined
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
      {viewMode === 'canvas' ? (
        <SpatialCanvas
          key={activeBoardId}
          boardId={activeBoardId}
          boardTitle={activeBoardMeta.label}
          focusNodeId={deepLinkNodeId}
          hydratedAttemptedSet={hydratedAttemptedSet}
          tasks={allTasks}
          topics={topics}
          assets={assets}
          digests={digests}
          readOnly={daemonReadonly}
          runningTaskId={runningTaskId}
          onToggleTaskDone={(task) => void handleToggleDone(task)}
          onRunAgent={stageTask}
          onOpenTask={(task) => setModalState({ open: true, task, initialStatus: task.status })}
          onOpenAsset={(aid) => navigate(buildLibraryUrl({ asset: aid }))}
          onOpenTopic={(tid) => navigate(`/topics?topic=${encodeURIComponent(tid)}`)}
          onExportedProject={(pid) => navigate(`/build?project=${encodeURIComponent(pid)}`)}
          onBoardNodeCountChange={setActiveBoardNodeCount}
          onHydratingChange={setBoardHydrating}
        />
      ) : viewMode === 'kanban' ? (
        <TasksKanbanView
          tasks={filteredTasks}
          topicLookup={topicLookup}
          readOnly={daemonReadonly}
          runningTaskId={runningTaskId}
          onSelectTask={(task) => setModalState({ open: true, task, initialStatus: task.status })}
          onMoveStatus={(task, next) => void handleMoveStatus(task, next)}
          onStageDispatch={stageTask}
          onQuickAddTask={(title, status) => handleCreate({ title, status, priority: 'p2', assignee_kind: 'user' })}
        />
      ) : (
        <TaskListView
          testId="tasks-compact-checklist"
          tasks={filteredTasks}
          emptyText={t('tasks.emptyAll')}
          topicLookup={topicLookup}
          readOnly={daemonReadonly}
          runningTaskId={runningTaskId}
          onSelectTask={(task) => setModalState({ open: true, task, initialStatus: task.status })}
          onToggleDone={(task) => void handleToggleDone(task)}
          onMoveStatus={(task, next) => void handleMoveStatus(task, next)}
          onStageDispatch={stageTask}
          onQuickAddTask={async (title) => {
            await handleCreate({ title, status: 'todo', priority: 'p2', assignee_kind: 'user' })
          }}
        />
      )}

      {activeModalOpen && (
        <TaskDetailModal
          key={activeModalTask ? activeModalTask.id : `new-${modalState.initialStatus}`}
          open={activeModalOpen}
          task={activeModalTask}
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
