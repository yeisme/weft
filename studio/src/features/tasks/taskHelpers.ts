import type { TaskDTO, TaskPriority, TaskStatus } from '../../api/endpoints/tasks'
import type { BadgeTone } from '../../components/ui/Badge'
import type { TranslationKey } from '../../i18n'

export const TASK_STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'review', 'done']
export const TASK_PRIORITIES: readonly TaskPriority[] = ['p0', 'p1', 'p2', 'p3']

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  p0: 0,
  p1: 1,
  p2: 2,
  p3: 3,
}

export function taskStatusLabelKey(status: TaskStatus): TranslationKey {
  switch (status) {
    case 'in_progress':
      return 'tasks.statusInProgress'
    case 'review':
      return 'tasks.statusReview'
    case 'done':
      return 'tasks.statusDone'
    default:
      return 'tasks.statusTodo'
  }
}

export function taskStatusTone(status: TaskStatus): BadgeTone {
  switch (status) {
    case 'in_progress':
      return 'signal'
    case 'review':
      return 'star'
    case 'done':
      return 'ok'
    default:
      return 'neutral'
  }
}

export function taskPriorityLabelKey(priority: TaskPriority): TranslationKey {
  switch (priority) {
    case 'p0':
      return 'tasks.priorityP0'
    case 'p1':
      return 'tasks.priorityP1'
    case 'p3':
      return 'tasks.priorityP3'
    default:
      return 'tasks.priorityP2'
  }
}

export function taskPriorityTone(priority: TaskPriority): BadgeTone {
  switch (priority) {
    case 'p0':
      return 'danger'
    case 'p1':
      return 'star'
    case 'p2':
      return 'signal'
    default:
      return 'neutral'
  }
}

export function normalizeDateInput(iso?: string): string {
  if (!iso) return ''
  const trimmed = iso.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10)
  const d = new Date(trimmed)
  if (Number.isNaN(d.getTime())) return ''
  return d.toISOString().slice(0, 10)
}

export function classifyDueDate(dueAt?: string): 'none' | 'overdue' | 'today' | 'upcoming' {
  const dateStr = normalizeDateInput(dueAt)
  if (!dateStr) return 'none'
  const now = new Date()
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  if (dateStr < todayStr) return 'overdue'
  if (dateStr === todayStr) return 'today'
  return 'upcoming'
}

export function formatShortDueDate(dueAt?: string): string {
  const dateStr = normalizeDateInput(dueAt)
  if (!dateStr) return ''
  return dateStr.slice(5)
}

export function isTodayFocusTask(task: TaskDTO): boolean {
  if (task.status === 'done') return false
  if (task.priority === 'p0' || task.priority === 'p1') return true
  const due = classifyDueDate(task.due_at)
  return due === 'today' || due === 'overdue'
}

export function sortTasksForDisplay(tasks: readonly TaskDTO[]): TaskDTO[] {
  return [...tasks].sort((a, b) => {
    const pw = (PRIORITY_WEIGHT[a.priority] ?? 2) - (PRIORITY_WEIGHT[b.priority] ?? 2)
    if (pw !== 0) return pw
    const da = normalizeDateInput(a.due_at) || '9999-12-31'
    const db = normalizeDateInput(b.due_at) || '9999-12-31'
    if (da !== db) return da.localeCompare(db)
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    return b.updated_at.localeCompare(a.updated_at)
  })
}

export function parseCommaTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，\s]+/)
        .map((s) => s.trim().replace(/^#/, ''))
        .filter(Boolean),
    ),
  )
}
