import { useRef, useState, type DragEvent } from 'react'
import { Plus } from 'lucide-react'
import type { TaskDTO, TaskStatus } from '../../api/endpoints/tasks'
import { useIsMobile } from '../../app/useIsMobile'
import { Kinds } from '../../components/page/PageBar'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { useI18n } from '../../i18n'
import { ColumnHead, columnLayout, dropAnchor, OrderTools } from './boardLayout'
import type { TaskActs } from './taskActs'
import { TaskCard } from './TaskCard'
import { TASK_STATUSES, taskStatusLabelKey } from './taskHelpers'
import { readDraggedTaskId } from './taskTimelineHelpers'
import type { TaskBoard } from './useTaskBoard'

export interface TasksKanbanViewProps extends TaskActs {
  board?: TaskBoard
  tasks: readonly TaskDTO[]
  onQuickAddTask: (title: string, status: TaskStatus) => Promise<void>
}

/** One column for each state. A task is moved by dragging, or from its menu. */
export function TasksKanbanView({ board, tasks, onQuickAddTask, ...acts }: TasksKanbanViewProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const mobile = useIsMobile()
  const root = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState<TaskStatus | null>(null)
  const active = focus ?? TASK_STATUSES.find((status) => tasks.some((task) => task.status === status)) ?? 'todo'
  const [drafts, setDrafts] = useState<Partial<Record<TaskStatus, string>>>({})
  const [busy, setBusy] = useState<TaskStatus | null>(null)
  const [anchor, setAnchor] = useState<string>()
  const [held, setHeld] = useState<string | null>(null)
  const [over, setOver] = useState<TaskStatus | null>(null)
  const manual = board?.prefs.manual ?? false
  useArrowFocus(root)

  const hold = (id: string | null) => { setHeld(id); if (!id) setOver(null) }
  const add = async (status: TaskStatus) => {
    const title = drafts[status]?.trim()
    if (!title || acts.readOnly || busy) return
    setBusy(status)
    try {
      await onQuickAddTask(title, status)
      setDrafts((was) => ({ ...was, [status]: '' }))
    } catch { /* The page says what went wrong, and the words stay for another try. */ } finally {
      setBusy(null)
    }
  }
  const drop = (status: TaskStatus, e: DragEvent) => {
    e.preventDefault()
    const task = tasks.find((item) => item.id === readDraggedTaskId(e.dataTransfer, held))
    hold(null)
    if (acts.readOnly || !task) return
    if (board && manual) board.move(task, task.status === status ? {} : { status }, dropAnchor(e))
    else if (task.status !== status) acts.onPatchTask(task, { status })
  }

  return (
    <div ref={root} className="flex min-h-full flex-col">
      {mobile && (
        <Kinds label={zh ? '列' : 'Column'} value={active} onChange={setFocus} options={TASK_STATUSES.map((status) => ({ value: status, label: t(taskStatusLabelKey(status)), count: tasks.filter((task) => task.status === status).length, testId: `kanban-focus-${status}` }))} />
      )}
      <div data-testid="tasks-kanban-board" aria-label={zh ? '按状态分列' : 'By state'} className="weft-board min-h-0 flex-1 overflow-x-auto"
        style={{ gridTemplateColumns: mobile ? 'minmax(0, 1fr)' : columnLayout(tasks, board?.prefs.expanded, over).gridTemplateColumns }}>
        {TASK_STATUSES.filter((status) => !mobile || status === active).map((status) => {
          const items = tasks.filter((item) => item.status === status)
          const name = t(taskStatusLabelKey(status))
          return (
            <section key={status} className="weft-column" data-testid={`kanban-col-${status}`} data-drag-over={over === status ? 'true' : undefined}
              onDragOver={(e) => { if (acts.readOnly) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; if (manual) setAnchor(dropAnchor(e)); setOver(status) }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((was) => (was === status ? null : was)) }}
              onDrop={(e) => drop(status, e)}>
              {!mobile && <ColumnHead status={status} count={items.length} total={board?.totals.filter((item) => item.status === status).length ?? items.length} board={board} testId={`kanban-count-${status}`} />}
              {items.map((task) => (
                <TaskCard key={task.id} testId={`kanban-card-${task.id}`} task={task} show={['priority', 'who', 'topic', 'due']} compact={board?.prefs.compact} held={held === task.id} busy={board?.busy} landing={over === status && anchor === task.id && held !== task.id}
                  tools={board && <OrderTools board={board} task={task} items={items} />} onHold={hold} {...acts} />
              ))}
              {!acts.readOnly && (
                <form className="weft-column-write" onSubmit={(e) => { e.preventDefault(); void add(status) }}>
                  <Plus size={15} aria-hidden="true" />
                  <input type="text" className="weft-bare-input" data-testid={`kanban-quick-add-${status}`} value={drafts[status] ?? ''} onChange={(e) => setDrafts((was) => ({ ...was, [status]: e.target.value }))}
                    aria-label={zh ? `新建到「${name}」` : `New in ${name}`} placeholder={zh ? '新建' : 'New'} />
                </form>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
