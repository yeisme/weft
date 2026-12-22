import { SwimlaneMove, CardTools, ColumnTools, columnLayout, dropAnchor } from './TaskBoardControls'
import { toggleItem } from './taskBoardPreferences'
import type { TaskBoard } from './useTaskBoard'
import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Flag, FolderKanban, Plus } from 'lucide-react'
import type {
  CreateTaskRequest,
  TaskDTO,
  TaskPriority,
  TaskStatus,
  UpdateTaskRequest,
} from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { readDraggedTaskId } from './taskTimelineHelpers'
import { TasksSwimlaneCard } from './TasksSwimlaneCard'

export type SwimlaneGroupBy = 'priority' | 'topic' | 'project' | 'assignee'

export interface TasksSwimlaneViewProps {
  board?: TaskBoard
  projects?: readonly { id: string; title: string }[]
  quickDefaults?: Partial<CreateTaskRequest>
  tasks: readonly TaskDTO[]
  topics: readonly TopicDTO[]
  topicLookup: Map<string, { name: string; color?: string }>
  readOnly: boolean
  runningTaskId: string | null
  onSelectTask: (task: TaskDTO) => void
  onPatchTask: (task: TaskDTO, patch: UpdateTaskRequest) => void
  onStageDispatch: (task: TaskDTO) => void
  onQuickAddTask: (payload: CreateTaskRequest) => Promise<void>
}

interface SwimlaneDef {
  key: string
  label: string
  dot: string
}

const UNCATEGORIZED_LANE = '__none__'

export function TasksSwimlaneView({
  board,
  projects,
  quickDefaults,
  tasks,
  topics,
  topicLookup,
  readOnly,
  runningTaskId,
  onSelectTask,
  onPatchTask,
  onStageDispatch,
  onQuickAddTask,
}: TasksSwimlaneViewProps) {
  const { locale, t } = useI18n()
  const { m20t } = useM20CanvasT()
  const isZh = locale === 'zh-CN'

  const [localGroup, setGroupBy] = useState<SwimlaneGroupBy>('priority')
  const groupBy = board?.prefs.group ?? localGroup
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [anchor, setAnchor] = useState<string>()
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverCell, setDragOverCell] = useState<string | null>(null)
  const hoveredStatus = dragOverCell?.slice(dragOverCell.lastIndexOf(':') + 1)
  const { gridTemplateColumns, minWidth } = columnLayout(tasks, board?.prefs.expanded, hoveredStatus)
  const tracks = { gridTemplateColumns }
  const [activeAddCell, setActiveAddCell] = useState<string | null>(null)
  const [addDraft, setAddDraft] = useState('')
  const [submittingCell, setSubmittingCell] = useState<string | null>(null)

  const columns: Array<{ status: TaskStatus; label: string; dot: string }> = [
    { status: 'todo', label: m20t('tasks.kanbanTodo'), dot: 'var(--ink-3)' },
    { status: 'in_progress', label: m20t('tasks.kanbanInProgress'), dot: 'var(--signal)' },
    { status: 'review', label: t('tasks.statusReview'), dot: 'var(--star)' },
    { status: 'done', label: m20t('tasks.kanbanDone'), dot: 'var(--ok)' },
  ]

  const lanes = useMemo<SwimlaneDef[]>(() => {
    if (groupBy === 'priority') {
      return [
        { key: 'p0', label: isZh ? 'P0 · 紧急' : 'P0 · Critical', dot: 'var(--danger)' },
        { key: 'p1', label: isZh ? 'P1 · 高优' : 'P1 · High', dot: 'var(--star)' },
        { key: 'p2', label: isZh ? 'P2 · 常规' : 'P2 · Normal', dot: 'var(--signal)' },
        { key: 'p3', label: isZh ? 'P3 · 低优' : 'P3 · Low', dot: 'var(--ink-3)' },
      ]
    }
    if (groupBy === 'assignee') return [
      { key: 'user', label: t('tasks.assigneeUser'), dot: 'var(--ink-3)' },
      { key: 'agent', label: t('tasks.assigneeAgent'), dot: 'var(--signal)' },
    ]
    const entries = groupBy === 'project'
      ? (projects ?? []).map(p => ({ key: p.id, label: p.title, dot: 'var(--signal)' }))
      : topics.map(tp => ({ key: tp.id, label: tp.name, dot: tp.color || 'var(--signal)' }))
    const known = new Set(entries.map(entry => entry.key))
    for (const task of tasks) {
      const id = groupBy === 'project' ? task.project_id : task.topic_id
      if (id && !known.has(id)) {
        known.add(id)
        entries.push({ key: id, label: isZh ? '未加载 · ' + id : 'Unavailable · ' + id, dot: 'var(--ink-3)' })
      }
    }
    return [...entries, { key: UNCATEGORIZED_LANE, label: isZh ? '未归类' : 'Uncategorized', dot: 'var(--ink-3)' }]
  }, [groupBy, isZh, topics, projects, tasks, t])

  const laneKeyOf = (task: TaskDTO): string => {
    if (groupBy === 'priority') return task.priority
    if (groupBy === 'assignee') return task.assignee_kind
    return (groupBy === 'project' ? task.project_id : task.topic_id) || UNCATEGORIZED_LANE
  }

  const moveTo = (task: TaskDTO, lane: string, status: TaskStatus, before?: string) => {
    const patch: UpdateTaskRequest = {}
    if (task.status !== status) patch.status = status
    if (laneKeyOf(task) !== lane) {
      const value = lane === UNCATEGORIZED_LANE ? '' : lane
      if (groupBy === 'priority') patch.priority = lane as TaskPriority
      if (groupBy === 'project') patch.project_id = value
      if (groupBy === 'topic') {
        patch.topic_id = value
        if (task.module_id) patch.module_id = ''
      }
      if (groupBy === 'assignee') {
        patch.assignee_kind = lane === 'agent' ? 'agent' : 'user'
        patch.assignee_agent_id = lane === 'agent' ? 'weft-byok' : ''
      }
    }
    if (board?.prefs.manual) board.move(task, patch, before)
    else if (Object.keys(patch).length) onPatchTask(task, patch)
  }

  const handleDropCell = (laneKey: string, status: TaskStatus, e: React.DragEvent) => {
    e.preventDefault()
    const taskId = readDraggedTaskId(e.dataTransfer, draggingId)
    setDraggingId(null)
    setDragOverCell(null)
    if (readOnly || !taskId) return
    const task = tasks.find((item) => item.id === taskId)
    if (!task) return

    moveTo(task, laneKey, status, dropAnchor(e))
  }

  const submitCellQuickAdd = async (laneKey: string, status: TaskStatus) => {
    const cellKey = `${laneKey}:${status}`
    const title = addDraft.trim()
    if (!title || readOnly || submittingCell) return
    setSubmittingCell(cellKey)
    try {
      await onQuickAddTask({
        title,
        status,
        ...quickDefaults,
        priority: groupBy === 'priority' ? (laneKey as TaskPriority) : quickDefaults?.priority ?? 'p2',
        topic_id: groupBy === 'topic' ? (laneKey === UNCATEGORIZED_LANE ? undefined : laneKey) : quickDefaults?.topic_id,
        ...(groupBy === 'project' && { project_id: laneKey === UNCATEGORIZED_LANE ? undefined : laneKey }),
        assignee_kind: groupBy === 'assignee' ? (laneKey === 'agent' ? 'agent' : 'user') : quickDefaults?.assignee_kind ?? 'user',
      })
      setAddDraft('')
      setActiveAddCell(null)
    } catch {
      // Creation reports its error centrally. Keep the draft for retry.
    } finally {
      setSubmittingCell(null)
    }
  }

  return (
    <div data-testid="tasks-swimlane-view" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedPill<SwimlaneGroupBy>
          value={groupBy}
          onChange={group => {
            if (board) board.change({ group })
            else setGroupBy(group)
            setActiveAddCell(null)
          }}
          size="xs"
          ariaLabel={isZh ? '泳道分组维度' : 'Swimlane grouping'}
          options={[
            {
              value: 'priority',
              label: isZh ? '优先级' : 'Priority',
              icon: <Flag className="h-3 w-3" />,
              testId: 'swimlane-group-priority',
            },
            {
              value: 'topic',
              label: isZh ? '话题' : 'Topic',
              icon: <FolderKanban className="h-3 w-3" />,
              testId: 'swimlane-group-topic',
            },
            { value: 'assignee', label: isZh ? '执行者' : 'Assignee', testId: 'swimlane-group-assignee' },
            { value: 'project', label: isZh ? '项目' : 'Project', testId: 'swimlane-group-project' },
          ]}
        />
        <span className="text-[11px] text-[var(--ink-3)]">
          {isZh ? '跨格拖拽可同时更新泳道与状态' : 'Drag across cells to update lane and status together'}
        </span>
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="space-y-2" style={{ minWidth: minWidth + 2 }}>
          <div className="grid" style={tracks}>
            {columns.map((col) => (
              <div
                key={col.status}
                className="flex flex-wrap items-center justify-between text-[10px] rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-1.5"
              >
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col.dot }} />
                  <span className="text-[11.5px] font-semibold text-[var(--ink)]">{col.label}</span>
                </div>
                <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                  {tasks.filter((item) => item.status === col.status).length}
                  {board && <ColumnTools board={board} status={col.status} empty={!tasks.some(item => item.status === col.status)}/>}
                </span>
              </div>
            ))}
          </div>

          {lanes.map((lane) => {
            const laneTasks = tasks.filter((item) => laneKeyOf(item) === lane.key)
            const doneCount = laneTasks.filter((item) => item.status === 'done').length
            const ratio = laneTasks.length > 0 ? Math.round((doneCount / laneTasks.length) * 100) : 0
            const laneId = groupBy + ':' + lane.key
            const isCollapsed = board ? board.prefs.collapsed.includes(laneId) : Boolean(collapsed[laneId])

            return (
              <section
                key={lane.key}
                data-testid={`swimlane-lane-${lane.key}`}
                className="overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]"
              >
                <button
                  type="button"
                  data-testid={`swimlane-lane-toggle-${lane.key}`}
                  aria-expanded={!isCollapsed}
                  onClick={() =>
                    board ? board.change({ collapsed: toggleItem(board.prefs.collapsed, laneId) })
                      : setCollapsed((prev) => ({ ...prev, [laneId]: !prev[laneId] }))
                  }
                  className="flex w-full items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-canvas)]/60 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
                    )}
                    <span
                      className="h-3.5 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: lane.dot }}
                    />
                    <span className="truncate text-xs font-semibold text-[var(--ink)]">
                      {lane.label}
                    </span>
                    <span
                      data-testid={`swimlane-lane-count-${lane.key}`}
                      className="rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[var(--ink-2)]"
                    >
                      {laneTasks.length}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                      {doneCount}/{laneTasks.length}
                    </span>
                    <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--bg-well)]">
                      <div
                        className="h-full w-full origin-left rounded-full bg-[var(--ok)] transition-transform duration-200"
                        style={{ transform: `scaleX(${ratio / 100})` }}
                      />
                    </div>
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="grid divide-x divide-[var(--line)]" style={tracks}>
                    {columns.map((col) => {
                      const cellKey = `${lane.key}:${col.status}`
                      const cellTasks = laneTasks.filter((item) => item.status === col.status)
                      const isOver = dragOverCell === cellKey
                      const isAdding = activeAddCell === cellKey

                      return (
                        <div
                          key={col.status}
                          data-testid={`swimlane-cell-${lane.key}-${col.status}`}
                          data-drag-over={isOver ? 'true' : undefined}
                          onDragOver={(e) => {
                            if (readOnly) return
                            e.preventDefault()
                            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
                            if (board?.prefs.manual) setAnchor(dropAnchor(e))
                            setDragOverCell(cellKey)
                          }}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                              setDragOverCell((prev) => (prev === cellKey ? null : prev))
                            }
                          }}
                          onDrop={(e) => handleDropCell(lane.key, col.status, e)}
                          className={`flex flex-col gap-1.5 ${board?.prefs.compact ? 'min-h-10 p-1' : 'min-h-14 p-2'} ${
                            isOver
                              ? 'bg-[var(--signal-bg)]/35 ring-2 ring-inset ring-[var(--signal)]'
                              : ''
                          }`}
                        >
                          {cellTasks.map((task) => (
                            <TasksSwimlaneCard
                              key={task.id}
                              task={task}
                              groupBy={groupBy}
                              compact={board?.prefs.compact}
                              showInsertion={isOver && anchor === task.id && draggingId !== task.id}
                              controls={!readOnly && <>
                                {board && <CardTools board={board} task={task} items={cellTasks}/>}
                                <SwimlaneMove task={task} lanes={lanes} lane={lane.key} columns={columns}
                                  onMove={(key, status) => moveTo(task, key, status)}/>
                              </>}
                              topic={task.topic_id ? topicLookup.get(task.topic_id) : undefined}
                              readOnly={readOnly}
                              isRunning={runningTaskId === task.id}
                              isDragging={draggingId === task.id}
                              onSelectTask={onSelectTask}
                              onStageDispatch={onStageDispatch}
                              onDragStartTask={setDraggingId}
                              onDragEndTask={() => {
                                setDraggingId(null)
                                setDragOverCell(null)
                              }}
                            />
                          ))}

                          {!readOnly &&
                            (isAdding ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault()
                                  void submitCellQuickAdd(lane.key, col.status)
                                }}
                                className="mt-auto"
                              >
                                <input
                                  autoFocus
                                  type="text"
                                  data-testid={`swimlane-cell-input-${lane.key}-${col.status}`}
                                  value={addDraft}
                                  onChange={(e) => setAddDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setActiveAddCell(null)
                                      setAddDraft('')
                                    }
                                  }}
                                  onBlur={() => {
                                    if (!addDraft.trim()) setActiveAddCell(null)
                                  }}
                                  placeholder={isZh ? '输入标题，回车创建…' : 'Task title, press Enter…'}
                                  className="w-full rounded-[8px] border border-[var(--signal)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
                                />
                              </form>
                            ) : (
                              <button
                                type="button"
                                data-testid={`swimlane-cell-add-${lane.key}-${col.status}`}
                                aria-label={`${t('tasks.newTask')} · ${lane.label} · ${col.label}`}
                                onClick={() => {
                                  setActiveAddCell(cellKey)
                                  setAddDraft('')
                                }}
                                className="mt-auto flex h-6 w-full items-center justify-center gap-1 rounded-[7px] text-[10.5px] text-[var(--ink-3)] opacity-60 transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] hover:opacity-100 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            ))}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
