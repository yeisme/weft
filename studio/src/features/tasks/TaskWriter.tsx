import { useState, type MouseEvent, type Ref } from 'react'
import { Plus } from 'lucide-react'
import type { CreateTaskRequest, TaskPriority } from '../../api/endpoints/tasks'
import { useI18n } from '../../i18n'
import { TASK_PRIORITIES } from './taskHelpers'
import { computeBucketIso, TIMELINE_QUICK_BUCKETS, TIMELINE_QUICK_CHIP_LABELS, type TimelineDropBucket } from './taskTimelineHelpers'

/** The first line of the list, where the next task is written. When and how urgent only show while somebody writes. */
export function TaskWriter({ ref, into, onInto, onCreate }: {
  ref?: Ref<HTMLInputElement>
  /** Leaves out the choice of a day where there is none to choose. */
  into?: TimelineDropBucket
  onInto?: (bucket: TimelineDropBucket) => void
  onCreate: (payload: CreateTaskRequest) => Promise<void>
}) {
  const zh = useI18n().locale === 'zh-CN'
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<TaskPriority>('p2')
  const [busy, setBusy] = useState(false)
  // The field keeps the caret, and with it the choices stay on screen.
  const keep = (e: MouseEvent) => e.preventDefault()

  const submit = async () => {
    const name = title.trim()
    if (!name || busy) return
    setBusy(true)
    try {
      await onCreate({ title: name, status: 'todo', priority, assignee_kind: 'user', ...(into && { due_at: computeBucketIso(into) || undefined }) })
      setTitle('')
    } catch { /* The page says what went wrong, and the words stay for another try. */ } finally {
      setBusy(false)
    }
  }
  return (
    <form className="weft-write" data-on={title ? '' : undefined} onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
      <input ref={ref} value={title} onChange={(e) => setTitle(e.target.value)} data-testid="task-writer" aria-label={zh ? '新任务' : 'New task'} placeholder={zh ? '添加任务，回车保存' : 'Add a task and press Enter'} className="weft-bare-input" />
      <div className="weft-write-more" onMouseDown={keep}>
        {into && TIMELINE_QUICK_BUCKETS.map((bucket) => (
          <button key={bucket} type="button" className="weft-chip" data-size="sm" data-testid={`task-writer-${bucket}`} aria-pressed={into === bucket} onClick={() => onInto?.(bucket)}>{zh ? TIMELINE_QUICK_CHIP_LABELS[bucket].zh : TIMELINE_QUICK_CHIP_LABELS[bucket].en}</button>
        ))}
        {into && <i className="weft-page-rule" aria-hidden="true" />}
        {TASK_PRIORITIES.map((value) => (
          <button key={value} type="button" className="weft-chip" data-size="sm" data-testid={`task-writer-${value}`} aria-pressed={priority === value} onClick={() => setPriority(value)}>{value.toUpperCase()}</button>
        ))}
      </div>
    </form>
  )
}
