import type { CreateTaskRequest, TaskDTO, UpdateTaskRequest } from '../../api/endpoints/tasks'
import { MOBILE_MEDIA_QUERY } from '../../app/useIsMobile'
import { TASK_STATUSES } from './taskHelpers'
import { classifyTimelineBucket, computeBucketIso } from './taskTimelineHelpers'

export type TasksViewMode = 'canvas' | 'timeline' | 'kanban' | 'swimlane' | 'checklist'
export type TaskList = 'all' | 'today' | 'in_progress' | 'review' | 'done'
/** Where somebody is on the tasks page. How the tasks are shown there is the view, and one does not decide the other. */
export type TaskPlace = { kind: 'list'; id: TaskList } | { kind: 'topic' | 'project' | 'board'; id: string }

export const TASK_LISTS: readonly TaskList[] = ['all', 'today', 'in_progress', 'review', 'done']
export const TASKS_VIEW_STORAGE_KEY = 'weft-tasks-view-mode'
const LIST_VIEW_KEY = 'weft-tasks-list-view'
const VIEWS: readonly TasksViewMode[] = ['canvas', 'timeline', 'kanban', 'swimlane', 'checklist']
type ListView = Exclude<TasksViewMode, 'canvas'>

const asView = (raw: string | null | undefined) => VIEWS.find((view) => view === raw?.trim())
const saved = (key: string) => { try { return asView(localStorage.getItem(key)) } catch { return undefined } }
const onPhone = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(MOBILE_MEDIA_QUERY).matches)
const listView = (scope: string) => { const view = saved(LIST_VIEW_KEY + scope); return view && view !== 'canvas' ? view : 'timeline' }

export function rememberView(view: TasksViewMode, scope: string): void {
  try {
    localStorage.setItem(TASKS_VIEW_STORAGE_KEY + scope, view)
    if (view !== 'canvas') localStorage.setItem(LIST_VIEW_KEY + scope, view)
  } catch { /* works without */ }
}

/** The address says where; what it leaves open is as it was the last time. Only places with a board of their own have a canvas. */
export function resolveTasks(params: URLSearchParams, scope = ''): { place: TaskPlace; view: TasksViewMode } {
  const get = (key: string) => params.get(key)?.trim() || undefined
  const asked = asView(get('view'))
  const board = get('board') ?? (get('node') ? 'default' : undefined)
  if (board?.startsWith('topic:')) return { place: { kind: 'topic', id: board.slice(6) }, view: 'canvas' }
  if (board?.startsWith('project:')) return { place: { kind: 'project', id: board.slice(8) }, view: 'canvas' }
  if (board) return { place: { kind: 'board', id: board }, view: 'canvas' }
  const view = asked ?? saved(TASKS_VIEW_STORAGE_KEY + scope)
  for (const kind of ['topic', 'project'] as const) {
    const id = get(kind)
    if (id) return { place: { kind, id }, view: view ?? 'timeline' }
  }
  const list = TASK_LISTS.find((id) => id === get('list'))
  if (list || (view && view !== 'canvas')) return { place: { kind: 'list', id: list ?? 'all' }, view: asked && asked !== 'canvas' ? asked : list ? listView(scope) : (view as ListView) }
  // A canvas wants a desk. Whoever comes here on a phone for the first time begins with the days.
  if (!view && onPhone()) return { place: { kind: 'list', id: 'all' }, view: listView(scope) }
  return { place: { kind: 'board', id: 'default' }, view: 'canvas' }
}

/** Puts a place into an address and leaves alone what else it says, such as the task that is open. */
export function withPlace(params: URLSearchParams, place: TaskPlace, view?: TasksViewMode): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const key of ['list', 'topic', 'project', 'board', 'view', 'node']) next.delete(key)
  next.set(place.kind, place.id)
  if (view && place.kind !== 'board') next.set('view', view)
  return next
}

export const taskUrl = (place: TaskPlace, view?: TasksViewMode) => `/tasks?${withPlace(new URLSearchParams(), place, view)}`

export const boardOf = (place: TaskPlace) => (place.kind === 'board' ? place.id : place.kind === 'list' ? 'default' : `${place.kind}:${place.id}`)

/** The same place in another view. A list has no canvas, so it goes to the main one; a board of its own has no list, so it goes to all. */
export function placeFor(place: TaskPlace, view: TasksViewMode): TaskPlace {
  if (view === 'canvas') return place.kind === 'list' ? { kind: 'board', id: 'default' } : place
  return place.kind === 'board' ? { kind: 'list', id: 'all' } : place
}

export function isInPlace(task: TaskDTO, place: TaskPlace): boolean {
  if (place.kind === 'topic') return task.topic_id === place.id
  if (place.kind === 'project') return task.project_id === place.id
  if (place.kind === 'board' || place.id === 'all') return true
  if (place.id !== 'today') return task.status === place.id
  return task.status !== 'done' && ['overdue', 'today'].includes(classifyTimelineBucket(task.due_at))
}

/** What a task has to be to lie here: for one that is made here, and for one that is dropped here. */
export function valuesOf(place: TaskPlace): UpdateTaskRequest & Partial<CreateTaskRequest> {
  if (place.kind === 'topic') return { topic_id: place.id }
  if (place.kind === 'project') return { project_id: place.id }
  if (place.kind === 'board' || place.id === 'all') return {}
  if (place.id === 'today') return { due_at: computeBucketIso('today') }
  return { status: TASK_STATUSES.find((status) => status === place.id) }
}

/** The change that brings a task here, or nothing where it lies here already. */
export function moveInto(task: TaskDTO, place: TaskPlace): UpdateTaskRequest | null {
  const patch = valuesOf(place) as UpdateTaskRequest
  if (!Object.keys(patch).length || isInPlace(task, place)) return null
  // A module belongs to its topic, so it does not come along to another one.
  return patch.topic_id && task.module_id ? { ...patch, module_id: '' } : patch
}
