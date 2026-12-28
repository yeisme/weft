import { Bot, CalendarDays, Check, CircleDot, FileText, Flag, FolderOpen, PanelRight, RotateCcw, SquareCheck, Trash2 } from 'lucide-react'
import type { TaskDTO, UpdateTaskRequest } from '../../api/endpoints/tasks'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import type { formatTranslation, TranslationKey } from '../../i18n'
import { TASK_PRIORITIES, TASK_STATUSES, taskPriorityLabelKey, taskStatusLabelKey } from './taskHelpers'
import { computeBucketIso, computePostponeOneDayIso } from './taskTimelineHelpers'

export interface TaskMenuDoes {
  open: () => void
  toggle: () => void
  patch: (patch: UpdateTaskRequest) => void
  dispatch: () => void
  choose: () => void
  openTopic?: () => void
  openProject?: () => void
  remove: () => void
}
type Translate = (key: TranslationKey, params?: Parameters<typeof formatTranslation>[2]) => string

const icon = 'h-4 w-4'

/** Everything that can be done with a task, the same in every view. `more` is what only the view it came from can do. */
export function taskMenu(task: TaskDTO, does: TaskMenuDoes, zh: boolean, t: Translate, more: readonly ContextMenuItem[] = []): ContextMenuItem[] {
  const done = task.status === 'done'
  const chips = (list: readonly { id: string; label: string; title?: string; on?: boolean; run: () => void }[]) => (close: () => void) => (
    <span className="flex gap-0.5">
      {list.map((item) => (
        <button key={item.id} type="button" role="menuitem" data-testid={`task-menu-${item.id}`} title={item.title} aria-label={item.title} aria-pressed={item.on} className="weft-chip" data-size="sm" style={{ paddingInline: 8 }} onClick={(e) => { e.stopPropagation(); close(); item.run() }}>{item.label}</button>
      ))}
    </span>
  )
  return [
    { id: 'open', label: zh ? '打开' : 'Open', icon: <PanelRight className={icon} />, onSelect: does.open },
    { id: 'toggle', label: done ? (zh ? '改回待办' : 'Not done') : zh ? '标记完成' : 'Mark as done', icon: done ? <RotateCcw className={icon} /> : <Check className={icon} />, onSelect: does.toggle },
    { id: 'line-when', divider: true },
    { id: 'due', label: zh ? '日期' : 'Due', icon: <CalendarDays className={icon} />, row: chips([
      { id: 'today', label: zh ? '今天' : 'Today', run: () => does.patch({ due_at: computeBucketIso('today') }) },
      { id: 'tomorrow', label: zh ? '明天' : 'Tmrw', title: zh ? '明天' : 'Tomorrow', run: () => does.patch({ due_at: computeBucketIso('tomorrow') }) },
      { id: 'later', label: '+1', title: zh ? '晚一天' : 'One day later', run: () => does.patch({ due_at: computePostponeOneDayIso(task.due_at) }) },
      ...(task.due_at ? [{ id: 'never', label: zh ? '不定' : 'None', title: zh ? '不定日期' : 'No date', run: () => does.patch({ due_at: '' }) }] : []),
    ]) },
    { id: 'priority', label: zh ? '紧急' : 'Priority', icon: <Flag className={icon} />, row: chips(TASK_PRIORITIES.map((value) => ({ id: value, label: value.toUpperCase(), title: t(taskPriorityLabelKey(value)), on: task.priority === value, run: () => { if (task.priority !== value) does.patch({ priority: value }) } }))) },
    { id: 'line-state', divider: true },
    ...TASK_STATUSES.map((status) => ({ id: `status-${status}`, label: t(taskStatusLabelKey(status)), icon: <CircleDot className={icon} />, checked: task.status === status, onSelect: () => { if (task.status !== status) does.patch({ status }) } })),
    ...(more.length ? [{ id: 'line-more', divider: true }, ...more] : []),
    { id: 'line-do', divider: true },
    { id: 'dispatch', label: zh ? '交给 Agent 做' : 'Hand to an agent', icon: <Bot className={icon} />, onSelect: does.dispatch },
    { id: 'choose', label: zh ? '选中' : 'Select', icon: <SquareCheck className={icon} />, onSelect: does.choose },
    ...(does.openTopic ? [{ id: 'topic', label: zh ? '打开话题' : 'Open the topic', icon: <FolderOpen className={icon} />, onSelect: does.openTopic }] : []),
    ...(does.openProject ? [{ id: 'project', label: zh ? '打开文档' : 'Open the document', icon: <FileText className={icon} />, onSelect: does.openProject }] : []),
    { id: 'line-gone', divider: true },
    { id: 'delete', label: zh ? '删除' : 'Delete', icon: <Trash2 className={icon} />, danger: true, onSelect: does.remove },
  ]
}
