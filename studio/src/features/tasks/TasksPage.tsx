import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Bot, Flame, Kanban, List, Plus, Search, User } from 'lucide-react'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import {
  createTask,
  deleteTask,
  listTasks,
  runTaskWithAgent,
  tasksQueryKeys,
  updateTask,
  type CreateTaskRequest,
  type TaskDTO,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskRequest,
} from '../../api/endpoints/tasks'
import { listTopics, topicsQueryKeys } from '../../api/endpoints/topics'
import { buildBuildUrl } from '../../app/router'
import { MENTION_CANDIDATES_QUERY_KEY } from '../../components/markdown/mentionSources'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { TaskDetailModal } from './TaskDetailModal'
import {
  isTodayFocusTask,
  sortTasksForDisplay,
  TASK_PRIORITIES,
  taskPriorityLabelKey,
} from './taskHelpers'
import { TaskKanbanBoard } from './TaskKanbanBoard'
import { TaskListView } from './TaskListView'

type TasksViewMode = 'kanban' | 'list' | 'today'
type AssigneeFilter = 'all' | 'user' | 'agent'

export function TasksPage() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const revealAiDrawer = useUIStore((s) => s.revealAiDrawer)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)

  const [viewMode, setViewMode] = useState<TasksViewMode>('kanban')
  const [priorityFilter, setPriorityFilter] = useState<string>('all')
  const [topicFilter, setTopicFilter] = useState<string>('all')
  const [assigneeFilter, setAssigneeFilter] = useState<AssigneeFilter>('all')
  const [search, setSearch] = useState('')
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null)
  const [modalState, setModalState] = useState<{
    open: boolean
    task: TaskDTO | null
    initialStatus: TaskStatus
  }>({
    open: false,
    task: null,
    initialStatus: 'todo',
  })

  const tasksQuery = useQuery({
    queryKey: tasksQueryKeys.all,
    queryFn: ({ signal }) => listTasks(undefined, signal),
  })
  const topicsQuery = useQuery({
    queryKey: topicsQueryKeys.all,
    queryFn: ({ signal }) => listTopics(signal),
    staleTime: 20_000,
  })
  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    staleTime: 30_000,
  })

  const allTasks = useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data?.items])
  const topics = useMemo(() => topicsQuery.data?.items ?? [], [topicsQuery.data?.items])
  const agents = useMemo(() => agentsQuery.data?.items ?? [], [agentsQuery.data?.items])

  const deepLinkTaskId = searchParams.get('task')
  const urlNewModal = !daemonReadonly && searchParams.get('new') === '1'
  const deepLinkedTask = useMemo(
    () => (deepLinkTaskId ? allTasks.find((item) => item.id === deepLinkTaskId) ?? null : null),
    [allTasks, deepLinkTaskId],
  )

  const activeModalOpen = modalState.open || Boolean(deepLinkedTask) || urlNewModal
  const activeModalTask = modalState.open ? modalState.task : deepLinkedTask

  const { topicLookup, moduleLookup } = useMemo(() => {
    const tMap = new Map<string, { name: string; color?: string }>()
    const mMap = new Map<string, { name: string; topicId: string }>()
    for (const tp of topics) {
      tMap.set(tp.id, { name: tp.name, color: tp.color })
      for (const m of tp.modules ?? []) {
        mMap.set(m.id, { name: m.name, topicId: tp.id })
      }
    }
    return { topicLookup: tMap, moduleLookup: mMap }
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

  const todayTasks = useMemo(() => filteredTasks.filter(isTodayFocusTask), [filteredTasks])
  const openCount = useMemo(() => allTasks.filter((i) => i.status !== 'done').length, [allTasks])
  const doneCount = allTasks.length - openCount

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
    void qc.invalidateQueries({ queryKey: topicsQueryKeys.all })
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
    await createTask(payload)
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

  const handleRunAgent = async (task: TaskDTO) => {
    if (daemonReadonly) return
    setRunningTaskId(task.id)
    try {
      const res = await runTaskWithAgent(task.id, {
        agent_id: task.assignee_agent_id || undefined,
      })
      if (res.session_id) setActiveSessionId(res.session_id)
      revealAiDrawer('thread')
      invalidate()
      void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
      pushToast({
        tone: 'success',
        title: t('tasks.agentDispatchedToast', { title: task.title }),
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setRunningTaskId(null)
    }
  }

  const priorityOptions = useMemo(
    () => [
      { value: 'all', label: t('tasks.priorityAll') },
      ...TASK_PRIORITIES.map((p) => ({ value: p, label: t(taskPriorityLabelKey(p)) })),
    ],
    [t],
  )
  const topicOptions = useMemo(
    () => [
      { value: 'all', label: t('tasks.topicAll') },
      ...topics.map((tp) => ({ value: tp.id, label: tp.name })),
    ],
    [t, topics],
  )

  return (
    <PageFrame
      testId="tasks-page"
      title={t('tasks.title')}
      subtitle={`${t('tasks.subtitle')} · ${t('tasks.openCountSummary', { open: openCount, done: doneCount })}`}
      bottomClearance
      actions={
        <>
          <SegmentedPill<TasksViewMode>
            value={viewMode}
            onChange={setViewMode}
            size="xs"
            ariaLabel={t('tasks.viewToggleAria')}
            options={[
              { value: 'kanban', label: t('tasks.viewKanban'), icon: <Kanban className="h-3 w-3" />, testId: 'tasks-view-kanban' },
              { value: 'list', label: t('tasks.viewList'), icon: <List className="h-3 w-3" />, testId: 'tasks-view-list' },
              { value: 'today', label: t('tasks.viewToday'), icon: <Flame className="h-3 w-3" />, count: todayTasks.length, testId: 'tasks-view-today' },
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
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-7 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 focus-within:border-[var(--line-strong)]">
              <Search className="h-3 w-3 text-[var(--ink-3)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                data-testid="tasks-search-input"
                placeholder={t('tasks.searchPlaceholder')}
                className="w-36 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none sm:w-44"
              />
            </div>

            <CustomSelect
              value={priorityFilter}
              onChange={(v) => setPriorityFilter(v as TaskPriority | 'all')}
              options={priorityOptions}
              variant="compact"
              ariaLabel={t('tasks.filterPriorityAria')}
              dataTestId="tasks-filter-priority"
              className="w-32"
            />
            <CustomSelect
              value={topicFilter}
              onChange={setTopicFilter}
              options={topicOptions}
              variant="compact"
              ariaLabel={t('tasks.filterTopicAria')}
              dataTestId="tasks-filter-topic"
              className="w-36"
            />
          </div>

          <SegmentedPill<AssigneeFilter>
            value={assigneeFilter}
            onChange={setAssigneeFilter}
            size="xs"
            ariaLabel={t('tasks.filterAssigneeAria')}
            options={[
              { value: 'all', label: t('tasks.assigneeAll'), testId: 'tasks-assignee-filter-all' },
              { value: 'user', label: t('tasks.assigneeUser'), icon: <User className="h-3 w-3" />, testId: 'tasks-assignee-filter-user' },
              { value: 'agent', label: t('tasks.assigneeAgent'), icon: <Bot className="h-3 w-3" />, testId: 'tasks-assignee-filter-agent' },
            ]}
          />
        </>
      }
    >
      {viewMode === 'kanban' ? (
        <TaskKanbanBoard
          tasks={filteredTasks}
          topicLookup={topicLookup}
          moduleLookup={moduleLookup}
          readOnly={daemonReadonly}
          runningTaskId={runningTaskId}
          onSelectTask={(task) => setModalState({ open: true, task, initialStatus: task.status })}
          onCreateInStatus={(status) => setModalState({ open: true, task: null, initialStatus: status })}
          onMoveStatus={(task, next) => void handleMoveStatus(task, next)}
          onToggleDone={(task) => void handleToggleDone(task)}
          onRunAgent={(task) => void handleRunAgent(task)}
        />
      ) : (
        <TaskListView
          testId={viewMode === 'today' ? 'tasks-today-list' : 'tasks-flat-list'}
          tasks={viewMode === 'today' ? todayTasks : filteredTasks}
          emptyText={viewMode === 'today' ? t('tasks.emptyToday') : t('tasks.emptyAll')}
          topicLookup={topicLookup}
          readOnly={daemonReadonly}
          runningTaskId={runningTaskId}
          onSelectTask={(task) => setModalState({ open: true, task, initialStatus: task.status })}
          onToggleDone={(task) => void handleToggleDone(task)}
          onMoveStatus={(task, next) => void handleMoveStatus(task, next)}
          onRunAgent={(task) => void handleRunAgent(task)}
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
          onRunAgent={handleRunAgent}
          onOpenProject={(pid) => navigate(buildBuildUrl(pid))}
        />
      )}
    </PageFrame>
  )
}
