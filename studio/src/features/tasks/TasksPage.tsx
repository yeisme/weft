import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { CreateTaskRequest, TaskDTO } from '../../api/endpoints/tasks'
import { useInspectorHost } from '../../app/InspectorSelection'
import { buildBuildUrl, buildLibraryUrl } from '../../app/router'
import { DocsIcon, DoneIcon } from '../../components/icons/places'
import { Question } from '../../components/page/Question'
import { SlotHost } from '../../components/page/Slots'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useUIStore } from '../../state/ui'
import { CanvasBoardSelector, resolveCanvasBoardMeta } from './CanvasBoardSelector'
import { SpatialCanvas } from './SpatialCanvas'
import type { TaskActs } from './taskActs'
import { manualOrder, matchesTaskFilters, useTaskBoardPreferences } from './taskBoardPreferences'
import { TaskDetailModal } from './TaskDetailModal'
import { sortTasksForDisplay, taskStatusLabelKey } from './taskHelpers'
import { TaskListView } from './TaskListView'
import { taskMenu } from './taskMenu'
import { TaskPickBar } from './TaskPickBar'
import { boardOf, isInPlace, placeFor, rememberView, resolveTasks, taskUrl, valuesOf, withPlace, type TasksViewMode } from './taskPlace'
import { TasksKinds, TasksTools } from './TasksBar'
import { TasksKanbanView } from './TasksKanbanView'
import { TasksSwimlaneView } from './TasksSwimlaneView'
import { TasksTimelineView } from './TasksTimelineView'
import { useTaskBoard } from './useTaskBoard'
import { useTasksPageActions } from './useTasksPageActions'
import { useTasksPageData } from './useTasksPageData'
import { useTaskScope } from './useTaskScope'
import './atelierTasks.css'

export function TasksPage() {
  const { scope, pending } = useTaskScope()
  return <AsyncState isLoading={pending}><ScopedTasksPage key={scope} scope={scope} /></AsyncState>
}

function ScopedTasksPage({ scope }: { scope: string }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const runningTaskId = useUIStore((s) => s.dispatchingTaskId)
  const inspector = useInspectorHost()

  const { place, view } = resolveTasks(params, scope)
  const canvas = view === 'canvas'
  const boardId = boardOf(place)
  useEffect(() => rememberView(view, scope), [scope, view])

  const settings = useTaskBoardPreferences(scope)
  const { prefs, change } = settings
  const [search, setSearch] = useState('')
  const [nodeCount, setNodeCount] = useState<{ board: string; count: number }>()
  const [hydrating, setHydrating] = useState(false)
  const [making, setMaking] = useState(false)
  const [doomed, setDoomed] = useState<TaskDTO | null>(null)
  const [opened, setOpened] = useState<TaskDTO | null>(null)
  const [hydratedAttemptedSet] = useState<Set<string>>(() => new Set())
  const menu = useContextMenu<{ task: TaskDTO; more?: readonly ContextMenuItem[] }>()
  const { allTasks, topics, projects, boards, agents, assets, digests, isLoading, isError, isPartialError, error, refetch } = useTasksPageData()

  const topicLookup = useMemo(() => new Map(topics.map((topic) => [topic.id, { name: topic.name, color: topic.color }])), [topics])
  const here = useMemo(() => allTasks.filter((task) => isInPlace(task, place)), [allTasks, place.kind, place.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const manual = prefs.manual && (view === 'kanban' || view === 'swimlane')
  const shown = useMemo(() => {
    const list = here.filter((task) => matchesTaskFilters(task, prefs, search))
    return manual ? list.sort(manualOrder) : sortTasksForDisplay(list)
  }, [here, manual, prefs, search])

  const actions = useTasksPageActions({ activeBoardId: boardId, canvas, allTasksCount: allTasks.length, isShown: (task) => isInPlace(task, place) && matchesTaskFilters(task, prefs, search), topics, assets })
  const board = useTaskBoard(settings, allTasks, shown, readOnly, actions.refresh)

  const go = (next: TasksViewMode) => setParams(withPlace(params, placeFor(place, next), next), { replace: true })

  // ---- One task: beside the list where there is room for it, over it where there is none.
  const linked = params.get('task')
  const openTask = opened ?? (linked ? allTasks.find((task) => task.id === linked) ?? null : null)
  const making_ = making || (!readOnly && params.get('new') === '1')
  const open = (task: TaskDTO) => {
    if (!inspector) return setOpened(task)
    const next = new URLSearchParams(params)
    next.set('task', task.id)
    next.delete('new')
    setParams(next)
    const state = useUIStore.getState()
    state.setInspectorTab(state.agentLocked ? 'ai' : 'details')
  }
  const close = () => {
    setOpened(null)
    setMaking(false)
    if (!params.has('task') && !params.has('new')) return
    const next = new URLSearchParams(params)
    next.delete('task')
    next.delete('new')
    setParams(next, { replace: true })
  }

  // ---- What is made here belongs here.
  const mine: Partial<CreateTaskRequest> = {
    ...(prefs.priority !== 'all' && { priority: prefs.priority }), ...(prefs.assignee !== 'all' && { assignee_kind: prefs.assignee }), ...(place.kind === 'list' && place.id === 'done' ? {} : valuesOf(place)),
  }
  const create = (payload: CreateTaskRequest) => actions.create({ ...payload, ...mine, ...(payload.priority && payload.priority !== 'p2' && { priority: payload.priority }), ...(payload.due_at !== undefined && { due_at: payload.due_at }) })

  const acts: TaskActs = {
    topicLookup, readOnly, runningTaskId, onSelectTask: open, onToggleDone: (task) => void actions.toggle(task), onPatchTask: (task, patch) => void actions.patch(task, patch), onStageDispatch: actions.stage,
    onMenu: readOnly ? undefined : (task, at, more) => menu.openAt(at.x, at.y, { task, more }), chosen: board.chosen.map((task) => task.id), onChoose: readOnly ? undefined : board.choose,
  }
  useEffect(() => {
    if (canvas || readOnly) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'a' || e.defaultPrevented) return
      if (e.target instanceof HTMLElement && (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable)) return
      e.preventDefault()
      board.chooseAll()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const meta = resolveCanvasBoardMeta(boardId, topics, st('canvas.boardDefault'), projects)
  const topic = place.kind === 'topic' ? topics.find((item) => item.id === place.id) : undefined
  const project = place.kind === 'project' ? projects.find((item) => item.id === place.id) : undefined
  const name = place.kind === 'list' ? (place.id === 'all' ? (zh ? '全部任务' : 'All tasks') : place.id === 'today' ? (zh ? '今天' : 'Today') : t(taskStatusLabelKey(place.id))) : topic?.name ?? project?.title ?? meta.label
  const placeMenu: ContextMenuItem[] = topic || project ? [
    { id: 'open', label: topic ? (zh ? '打开话题' : 'Open the topic') : zh ? '打开文档' : 'Open the document', onSelect: () => navigate(topic ? `/topics?topic=${encodeURIComponent(topic.id)}` : buildBuildUrl(project!.id)) },
    { id: 'canvas', label: zh ? '看画布' : 'Show the board', onSelect: () => navigate(taskUrl(place, 'canvas')) },
  ] : []
  const filtered = Boolean(search.trim()) || prefs.priority !== 'all' || prefs.assignee !== 'all'
  const isDoneList = place.kind === 'list' && place.id === 'done'
  const target = menu.menu.data

  const body = () => {
    if (canvas) return (
      <SpatialCanvas key={boardId} boardId={boardId} boardTitle={meta.label} focusNodeId={params.get('node')} taskDetailOpen={Boolean(openTask) || making_} onClearTaskDetail={close} hydratedAttemptedSet={hydratedAttemptedSet}
        tasks={allTasks} topics={topics} assets={assets} digests={digests} readOnly={readOnly} runningTaskId={runningTaskId} onToggleTaskDone={acts.onToggleDone} onRunAgent={actions.stage} onOpenTask={open}
        onOpenAsset={(id) => navigate(buildLibraryUrl({ asset: id }))} onOpenTopic={(id) => navigate(`/topics?topic=${encodeURIComponent(id)}`)} onExportedProject={(id) => navigate(buildBuildUrl(id))}
        onBoardNodeCountChange={(count) => setNodeCount((was) => (was?.board === boardId && was.count === count ? was : { board: boardId, count }))} onHydratingChange={setHydrating} />
    )
    if (filtered && !shown.length && here.length) return (
      <EmptyState testId="tasks-no-match" icon={<DoneIcon size={30} />} title={search.trim() ? (zh ? `没有找到「${search.trim()}」` : `Nothing found for “${search.trim()}”`) : zh ? '没有符合条件的任务' : 'No task matches'}
        body={zh ? `这里一共有 ${here.length} 个任务。` : `There are ${here.length} tasks here.`}
        action={{ label: zh ? '清除筛选' : 'Clear the filter', onClick: () => { setSearch(''); change({ priority: 'all', assignee: 'all' }) } }} />
    )
    if (view === 'timeline') return <TasksTimelineView key={`${place.kind}-${place.id}`} tasks={shown} writes={!isDoneList} onCreateTask={create} {...acts} />
    if (view === 'kanban') return <TasksKanbanView board={board} tasks={shown} onQuickAddTask={(title, status) => create({ title, status })} {...acts} />
    if (view === 'swimlane') return <TasksSwimlaneView board={board} groupBy={prefs.group} projects={projects} quickDefaults={mine} tasks={shown} topics={topics} onQuickAddTask={actions.create} {...acts} />
    return <TaskListView tasks={shown} writes={!isDoneList} onCreateTask={create} {...acts} />
  }

  return (
    <PageFrame testId="tasks-page" title={name} words={name} count={isDoneList ? shown.length : shown.filter((task) => task.status !== 'done').length} menu={placeMenu} menuLabel={zh ? '可以做的事' : 'Actions'}
      icon={topic ? <i className="weft-dot mr-0.5" style={topic.color ? { background: topic.color } : undefined} /> : project ? <DocsIcon size={18} /> : undefined}
      place={canvas ? <CanvasBoardSelector activeBoardId={boardId} activeNodeCount={nodeCount?.board === boardId ? nodeCount.count : undefined} boards={boards} topics={topics} projects={projects} readOnly={readOnly} hydrating={hydrating}
        onSelectBoard={(id) => navigate(taskUrl({ kind: 'board', id: id.trim() || 'default' }), { replace: true })} /> : undefined}
      search={canvas ? undefined : { value: search, onChange: setSearch, label: zh ? '搜任务' : 'Search tasks', testId: 'tasks-search-input' }}
      main={readOnly ? undefined : { label: t('tasks.newTask'), onClick: () => setMaking(true), testId: 'tasks-new-btn' }}
      toolbar={canvas ? <SlotHost name="tools" /> : <TasksKinds {...settings} />} actions={<TasksTools {...settings} view={view} onView={go} />}
      noPadding={canvas} scrollBody={!canvas} bottomClearance={!canvas}>
      <AsyncState isLoading={isLoading} error={isError ? error : undefined} onRetry={refetch} className="flex min-h-0 flex-1 flex-col">
        {isPartialError && <PartialDataNotice testId="tasks-partial-warning" body={t('tasks.partialData')} retryLabel={t('tasks.retryPartialData')} onRetry={refetch} />}
        {body()}
        {!canvas && <TaskPickBar board={board} agents={agents} all={shown.length} />}

        {(openTask || making_) && (
          <TaskDetailModal key={openTask ? openTask.id : 'new'} open task={making_ && !opened ? null : openTask} initial={mine} projects={projects} assets={assets} topics={topics} agents={agents} readOnly={readOnly}
            runningAgent={Boolean(openTask && runningTaskId === openTask.id)} onClose={close} onCreate={actions.create} onUpdate={actions.update} onDelete={actions.remove} onStageDispatch={actions.stage} onOpenProject={(id) => navigate(buildBuildUrl(id))} />
        )}
        <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={target ? target.task.title : undefined} testId="task-menu"
          items={target ? taskMenu(target.task, {
            open: () => open(target.task), toggle: () => acts.onToggleDone(target.task), patch: (patch) => acts.onPatchTask(target.task, patch), dispatch: () => actions.stage(target.task), choose: () => board.choose(target.task, false),
            openTopic: target.task.topic_id && place.kind !== 'topic' ? () => navigate(`/topics?topic=${encodeURIComponent(target.task.topic_id!)}`) : undefined,
            openProject: target.task.project_id && place.kind !== 'project' ? () => navigate(buildBuildUrl(target.task.project_id)) : undefined,
            remove: () => setDoomed(target.task),
          }, zh, t, target.more) : []} />
        {doomed && (
          <Question testId="task-delete" title={zh ? `删除「${doomed.title}」？` : `Delete “${doomed.title}”?`} body={zh ? '任务和它的说明会一起删掉，不能撤销。' : 'The task and its notes are deleted. This cannot be undone.'} yes={zh ? '删除' : 'Delete'} onNo={() => setDoomed(null)}
            onYes={() => { const { id } = doomed; setDoomed(null); if (openTask?.id === id) close(); void actions.remove(id) }} />
        )}
      </AsyncState>
    </PageFrame>
  )
}
