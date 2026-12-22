import { useState } from 'react'
import type { TaskDTO, TaskPriority, TaskStatus } from '../../api/endpoints/tasks'
import { TASK_PRIORITIES, TASK_STATUSES } from './taskHelpers'
import type { SwimlaneGroupBy } from './TasksSwimlaneView'

export interface TaskBoardPreferences {
  priority: TaskPriority | 'all'
  topic: string
  project: string
  assignee: 'user' | 'agent' | 'all'
  group: SwimlaneGroupBy
  compact: boolean
  manual: boolean
  expanded: TaskStatus[]
  limits: Partial<Record<TaskStatus, number>>
  collapsed: string[]
}

export const defaultPreferences: TaskBoardPreferences = {
  priority: 'all', topic: 'all', project: 'all', assignee: 'all', group: 'priority',
  compact: true, manual: false, expanded: [], limits: {}, collapsed: [],
}

export function readPreferences(key: string): TaskBoardPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!saved) return defaultPreferences
    const limits: TaskBoardPreferences['limits'] = {}
    for (const status of TASK_STATUSES) {
      const n = saved.limits?.[status]
      if (Number.isSafeInteger(n) && n > 0) limits[status] = n
    }
    return {
      priority: TASK_PRIORITIES.includes(saved.priority) ? saved.priority : 'all',
      topic: typeof saved.topic === 'string' ? saved.topic : 'all',
      project: typeof saved.project === 'string' ? saved.project : 'all',
      assignee: ['user', 'agent'].includes(saved.assignee) ? saved.assignee : 'all',
      group: ['topic', 'project', 'assignee'].includes(saved.group) ? saved.group : 'priority',
      compact: saved.compact !== false, manual: saved.manual === true, limits,
      expanded: TASK_STATUSES.filter(s => Array.isArray(saved.expanded) && saved.expanded.includes(s)),
      collapsed: Array.isArray(saved.collapsed) ? saved.collapsed.filter((s: unknown) => typeof s === 'string') : [],
    }
  } catch {
    return defaultPreferences
  }
}

export function useTaskBoardPreferences(scope: string) {
  const key = 'weft-task-board-v1:' + scope
  const [prefs, setPrefs] = useState(() => scope ? readPreferences(key) : defaultPreferences)
  function change(patch: Partial<TaskBoardPreferences>) {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    if (!scope) return
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Preferences remain usable when storage is disabled.
    }
  }
  return { prefs, change }
}

export function matchesTaskFilters(item: TaskDTO, prefs: TaskBoardPreferences, search: string) {
  if (prefs.project !== 'all' && item.project_id !== prefs.project) return false
  if (prefs.priority !== 'all' && item.priority !== prefs.priority) return false
  if (prefs.topic !== 'all' && item.topic_id !== prefs.topic) return false
  if (prefs.assignee !== 'all' && item.assignee_kind !== prefs.assignee) return false
  const q = search.trim().toLowerCase()
  return !q || [item.title, item.description_md, ...(item.tags ?? [])].join(' ').toLowerCase().includes(q)
}

export function manualOrder(a: TaskDTO, b: TaskDTO) {
  // Preserve ListTasks' priority / updated_at / id tie-breaks for legacy data.
  return a.sort_order - b.sort_order
}

export function toggleItem<T>(items: T[], key: T) {
  return items.includes(key) ? items.filter(item => item !== key) : [...items, key]
}
