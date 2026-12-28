import { useMemo, useRef, useState, type DragEvent } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import type { CreateTaskRequest, TaskDTO, TaskPriority, TaskStatus, UpdateTaskRequest } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { useI18n } from '../../i18n'
import { ColumnHead, columnLayout, dropAnchor, OrderTools } from './boardLayout'
import type { TaskActs } from './taskActs'
import { toggleItem } from './taskBoardPreferences'
import { TaskCard } from './TaskCard'
import type { TaskFact } from './TaskFacts'
import { TASK_PRIORITIES, TASK_STATUSES, taskPriorityLabelKey, taskStatusLabelKey } from './taskHelpers'
import { readDraggedTaskId } from './taskTimelineHelpers'
import type { TaskBoard } from './useTaskBoard'

export type SwimlaneGroupBy = 'priority' | 'topic' | 'project' | 'assignee'

export interface TasksSwimlaneViewProps extends TaskActs {
  board?: TaskBoard
  groupBy: SwimlaneGroupBy
  projects?: readonly { id: string; title: string }[]
  quickDefaults?: Partial<CreateTaskRequest>
  tasks: readonly TaskDTO[]
  topics: readonly TopicDTO[]
  onQuickAddTask: (payload: CreateTaskRequest) => Promise<void>
}

const NONE = '__none__'
/** What a lane says already is not said again on every card in it. */
const FACTS: Record<SwimlaneGroupBy, readonly TaskFact[]> = {
  priority: ['who', 'topic', 'due'], topic: ['priority', 'who', 'due'], project: ['priority', 'who', 'topic', 'due'], assignee: ['priority', 'topic', 'due'],
}

/** Two questions at once: across by state, down by something else. A drag answers both. */
export function TasksSwimlaneView({ board, groupBy, projects, quickDefaults, tasks, topics, onQuickAddTask, ...acts }: TasksSwimlaneViewProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const root = useRef<HTMLDivElement>(null)
  const [shut, setShut] = useState<string[]>([])
  const [anchor, setAnchor] = useState<string>()
  const [held, setHeld] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const collapsed = board?.prefs.collapsed ?? shut
  const { gridTemplateColumns, minWidth } = columnLayout(tasks, board?.prefs.expanded, over?.slice(over.lastIndexOf(':') + 1))
  useArrowFocus(root)

  const lanes = useMemo<{ key: string; label: string; color?: string }[]>(() => {
    if (groupBy === 'priority') return TASK_PRIORITIES.map((key) => ({ key, label: t(taskPriorityLabelKey(key)) }))
    if (groupBy === 'assignee') return [{ key: 'user', label: t('tasks.assigneeUser') }, { key: 'agent', label: t('tasks.assigneeAgent') }]
    const list: { key: string; label: string; color?: string }[] = groupBy === 'project' ? (projects ?? []).map((p) => ({ key: p.id, label: p.title })) : topics.map((topic) => ({ key: topic.id, label: topic.name, color: topic.color }))
    const known = new Set(list.map((lane) => lane.key))
    for (const task of tasks) {
      const id = groupBy === 'project' ? task.project_id : task.topic_id
      if (id && !known.has(id)) { known.add(id); list.push({ key: id, label: zh ? '已经不在了' : 'No longer there' }) }
    }
    return [...list, { key: NONE, label: groupBy === 'topic' ? (zh ? '没有话题' : 'No topic') : zh ? '没有文档' : 'No document' }]
  }, [groupBy, projects, t, tasks, topics, zh])

  const laneOf = (task: TaskDTO) => (groupBy === 'priority' ? task.priority : groupBy === 'assignee' ? task.assignee_kind : (groupBy === 'project' ? task.project_id : task.topic_id) || NONE)

  const moveTo = (task: TaskDTO, lane: string, status: TaskStatus, before?: string) => {
    const patch: UpdateTaskRequest = {}
    if (task.status !== status) patch.status = status
    if (laneOf(task) !== lane) {
      const value = lane === NONE ? '' : lane
      if (groupBy === 'priority') patch.priority = lane as TaskPriority
      if (groupBy === 'project') patch.project_id = value
      if (groupBy === 'topic') { patch.topic_id = value; if (task.module_id) patch.module_id = '' }
      if (groupBy === 'assignee') { patch.assignee_kind = lane === 'agent' ? 'agent' : 'user'; patch.assignee_agent_id = lane === 'agent' ? 'weft-byok' : '' }
    }
    if (board?.prefs.manual) board.move(task, patch, before)
    else if (Object.keys(patch).length) acts.onPatchTask(task, patch)
  }
  const hold = (id: string | null) => { setHeld(id); if (!id) setOver(null) }
  const drop = (lane: string, status: TaskStatus, e: DragEvent) => {
    e.preventDefault()
    const task = tasks.find((item) => item.id === readDraggedTaskId(e.dataTransfer, held))
    hold(null)
    if (!acts.readOnly && task) moveTo(task, lane, status, dropAnchor(e))
  }
  const add = async (lane: string, status: TaskStatus, title: string) => {
    if (!title || acts.readOnly || busy) return
    setBusy(true)
    const value = lane === NONE ? undefined : lane
    try {
      await onQuickAddTask({
        title, ...quickDefaults, status,
        priority: groupBy === 'priority' ? (lane as TaskPriority) : quickDefaults?.priority ?? 'p2',
        topic_id: groupBy === 'topic' ? value : quickDefaults?.topic_id,
        ...(groupBy === 'project' && { project_id: value }),
        assignee_kind: groupBy === 'assignee' ? (lane === 'agent' ? 'agent' : 'user') : quickDefaults?.assignee_kind ?? 'user',
      })
      setAdding(null)
    } catch { /* The page says what went wrong, and the words stay for another try. */ } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={root} data-testid="tasks-swimlane-view" className="overflow-x-auto pb-4">
      <div className="weft-lanes" style={{ '--lanes': `${minWidth + 60}px` } as React.CSSProperties}>
        <div className="grid gap-x-7" style={{ gridTemplateColumns }}>
          {TASK_STATUSES.map((status) => <ColumnHead key={status} status={status} board={board} count={tasks.filter((task) => task.status === status).length} total={board?.totals.filter((task) => task.status === status).length ?? 0} />)}
        </div>
        {lanes.map((lane) => {
          const inLane = tasks.filter((task) => laneOf(task) === lane.key)
          const done = inLane.filter((task) => task.status === 'done').length
          const id = `${groupBy}:${lane.key}`
          const open = !collapsed.includes(id)
          const others = lanes.filter((other) => other.key !== lane.key)
          return (
            <section key={lane.key} className="weft-lane" data-testid={`swimlane-lane-${lane.key}`}>
              <button type="button" className="weft-lane-head" data-testid={`swimlane-lane-toggle-${lane.key}`} aria-expanded={open} onClick={() => (board ? board.change({ collapsed: toggleItem(board.prefs.collapsed, id) }) : setShut((was) => toggleItem(was, id)))}>
                <ChevronRight size={13} strokeWidth={2.2} aria-hidden="true" />
                {lane.color && <i className="weft-dot" style={{ background: lane.color }} />}
                <span className="truncate">{lane.label}</span>
                <small data-testid={`swimlane-lane-count-${lane.key}`}>{inLane.length}</small>
                {inLane.length > 0 && <span className="weft-meter" data-full={done === inLane.length || undefined} title={zh ? `${done}/${inLane.length} 完成` : `${done}/${inLane.length} done`}><i style={{ transform: `scaleX(${done / inLane.length})` }} /></span>}
              </button>
              {open && (
                <div className="weft-board" style={{ gridTemplateColumns }}>
                  {TASK_STATUSES.map((status) => {
                    const cell = `${lane.key}:${status}`
                    const items = inLane.filter((task) => task.status === status)
                    return (
                      <div key={status} className="weft-column" data-testid={`swimlane-cell-${lane.key}-${status}`} data-drag-over={over === cell ? 'true' : undefined}
                        onDragOver={(e) => { if (acts.readOnly) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; if (board?.prefs.manual) setAnchor(dropAnchor(e)); setOver(cell) }}
                        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((was) => (was === cell ? null : was)) }}
                        onDrop={(e) => drop(lane.key, status, e)}>
                        {items.map((task) => (
                          <TaskCard key={task.id} testId={`swimlane-card-${task.id}`} task={task} show={FACTS[groupBy]} compact={board?.prefs.compact} held={held === task.id} landing={over === cell && anchor === task.id && held !== task.id}
                            tools={board && <OrderTools board={board} task={task} items={items} />} onHold={hold} {...acts}
                            more={others.map((other) => ({ id: `lane-${other.key}`, label: zh ? `换到「${other.label}」` : `Move to ${other.label}`, onSelect: () => moveTo(task, other.key, task.status) }))} />
                        ))}
                        {!acts.readOnly && (adding === cell ? (
                          <form className="weft-column-write" onSubmit={(e) => { e.preventDefault(); void add(lane.key, status, (new FormData(e.currentTarget).get('title') as string).trim()) }}>
                            <input autoFocus name="title" type="text" className="weft-bare-input" data-testid={`swimlane-cell-input-${lane.key}-${status}`} placeholder={zh ? '标题，回车保存' : 'Title, then Enter'} aria-label={zh ? '新任务' : 'New task'}
                              onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setAdding(null) } }} onBlur={(e) => { if (!e.target.value.trim()) setAdding(null) }} />
                          </form>
                        ) : (
                          <button type="button" className="weft-lane-add" data-testid={`swimlane-cell-add-${lane.key}-${status}`} aria-label={`${t('tasks.newTask')} · ${lane.label} · ${t(taskStatusLabelKey(status))}`} onClick={() => setAdding(cell)}><Plus size={15} /></button>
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
  )
}
