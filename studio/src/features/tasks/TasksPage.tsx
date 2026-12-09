import { useCallback, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CheckSquare, LayoutDashboard, Plus } from 'lucide-react'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import {
  canvasQueryKeys,
  createCanvasNode,
  listCanvasBoards,
} from '../../api/endpoints/canvas'
import { listResearchDigests, researchQueryKeys } from '../../api/endpoints/research'
import {
  createTask,
  deleteTask,
  listTasks,
  tasksQueryKeys,
  updateTask,
  type CreateTaskRequest,
  type TaskDTO,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskRequest,
} from '../../api/endpoints/tasks'
import { listTopics, topicsQueryKeys } from '../../api/endpoints/topics'
import { listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { buildBuildUrl, buildLibraryUrl } from '../../app/router'
import { MENTION_CANDIDATES_QUERY_KEY } from '../../components/markdown/mentionSources'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { splitEntityText } from '../ai/agentEntities'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { CanvasBoardSelector, resolveCanvasBoardMeta } from './CanvasBoardSelector'
import { SpatialCanvas } from './SpatialCanvas'
import { TaskDetailModal } from './TaskDetailModal'
import { sortTasksForDisplay } from './taskHelpers'
import { TaskListView } from './TaskListView'
import {
  TasksChecklistToolbar,
  type TasksAssigneeFilter,
} from './TasksChecklistToolbar'

type TasksViewMode = 'canvas' | 'checklist'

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

  const tasksQuery = useQuery({
    queryKey: tasksQueryKeys.all,
    queryFn: ({ signal }) => listTasks(undefined, signal),
  })
  const topicsQuery = useQuery({
    queryKey: topicsQueryKeys.all,
    queryFn: ({ signal }) => listTopics(signal),
    staleTime: 20_000,
  })
  const boardsQuery = useQuery({
    queryKey: canvasQueryKeys.boards,
    queryFn: ({ signal }) => listCanvasBoards(signal),
    staleTime: 15_000,
    retry: false,
  })
  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    staleTime: 30_000,
  })
  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ limit: 48 }),
    queryFn: ({ signal }) => listAssets({ limit: 48 }, signal),
    staleTime: 30_000,
  })
  const digestsQuery = useQuery({
    queryKey: researchQueryKeys.digests({ limit: 24 }),
    queryFn: ({ signal }) => listResearchDigests({ limit: 24 }, signal),
    staleTime: 30_000,
    retry: false,
  })

  const allTasks = useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data?.items])
  const topics = useMemo(() => topicsQuery.data?.items ?? [], [topicsQuery.data?.items])
  const boards = useMemo(() => boardsQuery.data?.boards ?? [], [boardsQuery.data?.boards])
  const agents = useMemo(() => agentsQuery.data?.items ?? [], [agentsQuery.data?.items])
  const assets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const digests = useMemo(() => digestsQuery.data?.digests ?? [], [digestsQuery.data?.digests])

  const activeBoardId = searchParams.get('board')?.trim() || 'default'
  const activeBoardMeta = useMemo(
    () => resolveCanvasBoardMeta(activeBoardId, topics, st('canvas.boardDefault')),
    [activeBoardId, st, topics],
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
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleMoveStatus = async (task: TaskDTO, nextStatus: TaskStatus) => {
    if (daemonReadonly || task.status === nextStatus) return
    try {
      await updateTask(task.id, { status: nextStatus })
      invalidate()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
      scrollBody={viewMode === 'checklist'}
      bottomClearance={viewMode === 'checklist'}
      actions={
        <>
          <CanvasBoardSelector
            activeBoardId={activeBoardId}
            activeNodeCount={viewMode === 'canvas' ? activeBoardNodeCount : undefined}
            boards={boards}
            topics={topics}
            readOnly={daemonReadonly}
            hydrating={boardHydrating}
            onSelectBoard={handleSelectBoard}
          />
          <SegmentedPill<TasksViewMode>
            value={viewMode}
            onChange={setViewMode}
            size="xs"
            ariaLabel={t('tasks.viewToggleAria')}
            options={[
              {
                value: 'canvas',
                label: st('canvas.viewSpatial'),
                icon: <LayoutDashboard className="h-3 w-3" />,
                testId: 'tasks-view-canvas',
              },
              {
                value: 'checklist',
                label: st('canvas.viewChecklist'),
                icon: <CheckSquare className="h-3 w-3" />,
                count: openCount,
                testId: 'tasks-view-checklist',
              },
            ]}
          />
          {!daemonReadonly && (
            <Button
              size="sm"
              variant="primary"
              data-testid="tasks-new-btn"
              onClick={() => setModalState({ open: true, task: null, initialStatus: 'todo' })}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('tasks.newTask')}</span>
            </Button>
          )}
        </>
      }
      toolbar={
        viewMode === 'checklist' ? (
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
    </PageFrame>
  )
}
