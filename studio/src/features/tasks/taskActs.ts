import type { MouseEvent } from 'react'
import type { TaskDTO, TaskPriority, UpdateTaskRequest } from '../../api/endpoints/tasks'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'

/** What every view can do with a task, so that it feels the same in all of them. */
export interface TaskActs {
  topicLookup: ReadonlyMap<string, { name: string; color?: string }>
  readOnly: boolean
  runningTaskId: string | null
  onSelectTask: (task: TaskDTO) => void
  onToggleDone: (task: TaskDTO) => void
  onPatchTask: (task: TaskDTO, patch: UpdateTaskRequest) => void
  onStageDispatch: (task: TaskDTO) => void
  /** Opens everything that can be done with it. `more` is what only this view can do. */
  onMenu?: (task: TaskDTO, at: { x: number; y: number }, more?: readonly ContextMenuItem[]) => void
  chosen?: readonly string[]
  /** Takes it into the choice, or out of it. `through` takes everything from the last one up to it. */
  onChoose?: (task: TaskDTO, through: boolean) => void
}

/** Most tasks are usual, and saying so on every one of them says nothing. */
export const PRIORITY_COLOR: Partial<Record<TaskPriority, string>> = { p0: 'var(--danger)', p1: 'var(--star)', p3: 'var(--ink-3)' }

const byTouch = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: none)').matches)

/** A click opens a task. With a key held, or on a phone where some are chosen already, it chooses. */
export function pressTask(e: MouseEvent, task: TaskDTO, acts: TaskActs): void {
  if (acts.onChoose && (e.metaKey || e.ctrlKey || e.shiftKey || (acts.chosen?.length && byTouch()))) {
    e.preventDefault()
    acts.onChoose(task, e.shiftKey)
  } else acts.onSelectTask(task)
}

export const under = (e: MouseEvent) => {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: box.right - 208, y: box.bottom + 4 }
}
