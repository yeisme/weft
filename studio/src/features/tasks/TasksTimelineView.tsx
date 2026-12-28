import { useMemo, useRef, useState, type DragEvent } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import type { CreateTaskRequest, TaskDTO } from '../../api/endpoints/tasks'
import { Part, Sheet } from '../../components/page/Part'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { useI18n } from '../../i18n'
import type { TaskActs } from './taskActs'
import { TaskLine } from './TaskLine'
import { TaskWriter } from './TaskWriter'
import {
  classifyTimelineBucket, computeBucketIso, hasDraggedTask, monthAndWeekday, readDraggedTaskId, TIMELINE_SECTION_META as META, TIMELINE_SECTIONS, type TimelineDropBucket,
  type TimelineSectionKey,
} from './taskTimelineHelpers'

export interface TasksTimelineViewProps extends TaskActs {
  tasks: readonly TaskDTO[]
  onCreateTask: (payload: CreateTaskRequest) => Promise<void>
  /** Where a new task goes unless somebody says otherwise. */
  bucket?: TimelineDropBucket
  /** Whether anything is written here. A list of what is done is only read. */
  writes?: boolean
}

/** The tasks by the day they are due. While one is held, the days without a task show as well, so that it can go there. */
export function TasksTimelineView({ tasks, onCreateTask, bucket = 'today', writes = true, ...acts }: TasksTimelineViewProps) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const root = useRef<HTMLDivElement>(null)
  const writer = useRef<HTMLInputElement>(null)
  const [into, setInto] = useState<TimelineDropBucket>(bucket)
  const [held, setHeld] = useState<string | null>(null)
  const [over, setOver] = useState<TimelineSectionKey | null>(null)
  const { grouped, completed } = useMemo(() => {
    const map: Record<TimelineSectionKey, TaskDTO[]> = { overdue: [], today: [], tomorrow: [], week: [], upcoming: [], unscheduled: [] }
    const done: TaskDTO[] = []
    for (const task of tasks) (task.status === 'done' ? done : map[classifyTimelineBucket(task.due_at)]).push(task)
    return { grouped: map, completed: done }
  }, [tasks])
  const onlyDone = tasks.length > 0 && completed.length === tasks.length
  const [showDone, setShowDone] = useState(false)
  useArrowFocus(root)

  // Whatever a drag changes on the page has to wait for the browser to take its picture, or the drag ends at once.
  const hold = (id: string | null) => { if (id) setTimeout(() => setHeld(id)); else { setHeld(null); setOver(null) } }
  const drop = (key: TimelineSectionKey, e: DragEvent) => {
    const task = tasks.find((item) => item.id === readDraggedTaskId(e.dataTransfer, held))
    hold(null)
    if (acts.readOnly || !task || !META[key].droppable) return
    e.preventDefault()
    acts.onPatchTask(task, { due_at: computeBucketIso(key as TimelineDropBucket) })
  }
  const line = (task: TaskDTO, show: readonly ('priority' | 'state' | 'who' | 'topic' | 'due')[]) => <TaskLine key={task.id} task={task} show={show} dragging={held === task.id} onHold={hold} {...acts} />

  return (
    <div ref={root}>
      <Sheet testId="tasks-timeline-view" className="weft-tasks">
        {writes && !acts.readOnly && <Part className="weft-masthead" name={<><b>{new Date().getDate()}</b><span>{monthAndWeekday(locale)}</span></>}><TaskWriter ref={writer} into={into} onInto={setInto} onCreate={onCreateTask} /></Part>}

        {TIMELINE_SECTIONS.filter((key) => grouped[key].length || held && META[key].droppable || (key === 'today' && writes && !onlyDone)).map((key) => {
          const list = grouped[key]
          const { droppable } = META[key]
          const name = zh ? META[key].zh : META[key].en
          return (
            <Part key={key} name={name} testId={`timeline-section-${key}`} tone={key === 'overdue' ? 'late' : undefined} over={over === key} count={list.length || undefined} countTestId={`timeline-count-${key}`}
              onDragOver={(e) => { if (droppable && !acts.readOnly && (held || hasDraggedTask(e.dataTransfer))) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(key) } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((was) => (was === key ? null : was)) }}
              onDrop={(e) => drop(key, e)}
              beside={droppable && writes && !acts.readOnly && (
                <button type="button" className="weft-icon-btn" data-size="sm" data-testid={`timeline-section-add-${key}`} aria-label={zh ? `在「${name}」新建` : `Add to ${name}`} title={zh ? `在「${name}」新建` : `Add to ${name}`}
                  onClick={() => { setInto(key as TimelineDropBucket); writer.current?.focus() }}><Plus size={15} /></button>
              )}>
              {list.length ? list.map((task) => line(task, key === 'today' || key === 'tomorrow' ? ['priority', 'state', 'who', 'topic'] : ['priority', 'state', 'who', 'topic', 'due']))
                : <p className="weft-part-none">{held ? (zh ? `放到这里，改到${name}` : `Drop here to move it to ${name.toLowerCase()}`) : zh ? '今天没有安排' : 'Nothing is due today'}</p>}
            </Part>
          )
        })}

        {completed.length > 0 && (
          <Part name={zh ? '已完成' : 'Done'} testId="timeline-section-completed" count={completed.length} countTestId="timeline-count-completed">
            {!onlyDone && (
              <button type="button" className="weft-more" data-testid="timeline-completed-toggle" aria-expanded={showDone} onClick={() => setShowDone((was) => !was)}>
                <span>{showDone ? (zh ? '收起' : 'Hide them') : zh ? `看这 ${completed.length} 个` : `Show ${completed.length === 1 ? 'it' : `all ${completed.length}`}`}</span><ChevronRight size={13} strokeWidth={2.2} aria-hidden="true" />
              </button>
            )}
            {(showDone || onlyDone) && completed.map((task) => line(task, ['topic', 'due']))}
          </Part>
        )}
      </Sheet>
    </div>
  )
}
