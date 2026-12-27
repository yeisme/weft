import { ArrowDown, ArrowUp, ChevronsLeftRight, ChevronsRightLeft } from 'lucide-react'
import type { TaskDTO, TaskStatus } from '../../api/endpoints/tasks'
import { useI18n } from '../../i18n'
import { toggleItem } from './taskBoardPreferences'
import { TASK_STATUSES, taskStatusLabelKey } from './taskHelpers'
import type { TaskBoard } from './useTaskBoard'

export const dropAnchor = (event: React.DragEvent) => (event.target as HTMLElement).closest<HTMLElement>('[data-task-anchor]')?.dataset.taskAnchor

/** Columns without a task are narrow until something is held over them or somebody widens them. */
export function columnLayout(tasks: readonly TaskDTO[], expanded: TaskStatus[] = [], hover?: string | null) {
  const narrow = TASK_STATUSES.map((status) => tasks.length > 0 && status !== hover && !expanded.includes(status) && !tasks.some((task) => task.status === status))
  // Four occupied columns fit beside both default rails on a 1440px desktop.
  const widths = narrow.map((empty) => (empty ? 132 : 200))
  return {
    gridTemplateColumns: widths.map((width, i) => `minmax(${width}px, ${narrow[i] ? '.32' : '1'}fr)`).join(' '),
    minWidth: widths.reduce<number>((width, value) => width + value, 0),
  }
}

/** The name of a column, how much is in it and how much there should be at most. */
export function ColumnHead({ status, count, total, board, testId }: { status: TaskStatus; count: number; total: number; board?: TaskBoard; testId?: string }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const name = t(taskStatusLabelKey(status))
  const limit = board?.prefs.limits[status]
  const wide = board?.prefs.expanded.includes(status) ?? false
  const says = `${wide ? (zh ? '收窄' : 'Narrow') : zh ? '展开' : 'Widen'} ${name}`
  return (
    <header className="weft-column-head">
      <h2>{name}</h2>
      <small data-testid={testId} data-over={limit && total > limit ? '' : undefined} title={limit ? (zh ? `最多 ${limit} 个` : `At most ${limit}`) : undefined}>{limit ? `${total}/${limit}` : count}</small>
      {board && !count && board.totals.length > 0 && (
        <button type="button" className="weft-icon-btn" data-size="sm" aria-expanded={wide} aria-label={says} title={says} onClick={() => board.change({ expanded: toggleItem(board.prefs.expanded, status) })}>
          {wide ? <ChevronsRightLeft size={13} /> : <ChevronsLeftRight size={13} />}
        </button>
      )}
    </header>
  )
}

/** One up, one down, for whoever put the tasks in an order of their own. */
export function OrderTools({ task, items, board }: { task: TaskDTO; items: readonly TaskDTO[]; board: TaskBoard }) {
  const zh = useI18n().locale === 'zh-CN'
  const i = items.indexOf(task)
  if (!board.prefs.manual) return null
  return (
    <>
      <button type="button" className="weft-icon-btn" data-size="sm" disabled={board.busy || i <= 0} aria-label={`${zh ? '上移' : 'Move up'} ${task.title}`} onClick={() => board.move(task, {}, items[i - 1]?.id)}><ArrowUp size={14} /></button>
      <button type="button" className="weft-icon-btn" data-size="sm" disabled={board.busy || i === items.length - 1} aria-label={`${zh ? '下移' : 'Move down'} ${task.title}`} onClick={() => board.move(task, {}, items[i + 2]?.id)}><ArrowDown size={14} /></button>
    </>
  )
}
