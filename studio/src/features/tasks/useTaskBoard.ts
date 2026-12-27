import { useEffect, useRef, useState } from 'react'
import { moveTask, type TaskMove } from '../../api/endpoints/taskMove'
import { updateTask, type TaskDTO, type UpdateTaskRequest } from '../../api/endpoints/tasks'
import { formatActionError } from '../../api/errorMessage'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { manualOrder, toggleItem, type useTaskBoardPreferences } from './taskBoardPreferences'

export type TaskBoard = ReturnType<typeof useTaskBoard>

/** What a move took away, in the form that puts it back. */
const placeOf = (task: TaskDTO, patch: UpdateTaskRequest, next?: string): Omit<TaskMove, 'expected_updated_at'> => ({
  status: task.status, before_id: next,
  ...(patch.priority !== undefined && { priority: task.priority }),
  ...(patch.topic_id !== undefined && { topic_id: task.topic_id ?? '', module_id: task.module_id ?? '' }),
  ...(patch.project_id !== undefined && { project_id: task.project_id ?? '', source_md_line: task.source_md_line ?? 0 }),
  ...(patch.assignee_kind !== undefined && { assignee_kind: task.assignee_kind, assignee_agent_id: task.assignee_agent_id ?? '' }),
})
const valuesBefore = (task: TaskDTO, patch: UpdateTaskRequest) =>
  Object.fromEntries(Object.keys(patch).map((key) => [key, (task as unknown as Record<string, unknown>)[key] ?? ''])) as UpdateTaskRequest

/** The order of tasks, and the choice of several of them. Both can be taken back like everything else. */
export function useTaskBoard(settings: ReturnType<typeof useTaskBoardPreferences>, all: readonly TaskDTO[], visible: readonly TaskDTO[], readOnly: boolean, refresh: () => Promise<void>) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const push = useUIStore((s) => s.pushToast)
  const remember = useUndoStore((s) => s.push)
  const [picked, setPicked] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const last = useRef<string | null>(null)
  const chosen = visible.filter((item) => picked.includes(item.id))

  async function run(action: () => Promise<void>) {
    if (readOnly || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await action()
    } catch (error) {
      push({ tone: 'error', ...formatActionError(error, t('common.actionFailed')) })
    } finally {
      await refresh()
      setBusy(false)
      lock.current = false
    }
  }

  function move(task: TaskDTO, patch: UpdateTaskRequest, before?: string) {
    if (task.id === before) return
    const column = all.filter((item) => item.status === task.status).sort(manualOrder)
    const next = column[column.findIndex((item) => item.id === task.id) + 1]?.id
    if (!Object.keys(patch).length && before === next) return
    void run(async () => {
      const there = { ...patch, status: patch.status ?? task.status, before_id: before } as Omit<TaskMove, 'expected_updated_at'>
      const back = placeOf(task, patch, next)
      // Every step needs the revision the one before it left behind.
      let revision = (await moveTask(task.id, { ...there, expected_updated_at: task.updated_at })).updated_at
      const step = (to: typeof there) => async () => {
        revision = (await moveTask(task.id, { ...to, expected_updated_at: revision })).updated_at
        await refresh()
      }
      remember({ label: zh ? `移动「${task.title}」` : `Move “${task.title}”`, scope: 'tasks', undo: step(back), redo: step(there) })
    })
  }

  /** The same change for everything that is chosen. What fails stays chosen. */
  function apply(patch: UpdateTaskRequest, label: string) {
    if (!chosen.length) return
    void run(async () => {
      const done: TaskDTO[] = []
      const failed: string[] = []
      for (const task of chosen) {
        try {
          await updateTask(task.id, patch)
          done.push(task)
        } catch {
          failed.push(task.id)
        }
      }
      setPicked(failed)
      const forAll = (values: (task: TaskDTO) => UpdateTaskRequest) => async () => {
        for (const task of done) await updateTask(task.id, values(task))
        await refresh()
      }
      if (done.length) remember({ label: zh ? `${done.length} 个任务：${label}` : `${done.length} tasks: ${label}`, scope: 'tasks', undo: forAll((task) => valuesBefore(task, patch)), redo: forAll(() => patch) })
      if (failed.length) push({ tone: 'error', title: zh ? `${failed.length} 个没有改成功，还选着` : `${failed.length} did not change and are still selected` })
    })
  }

  function choose(task: TaskDTO, through: boolean) {
    setPicked((was) => {
      const order = through && last.current ? [...document.querySelectorAll<HTMLElement>('[data-task-anchor]')].map((el) => el.dataset.taskAnchor ?? '') : []
      const [from, to] = [order.indexOf(last.current ?? ''), order.indexOf(task.id)].sort((a, b) => a - b)
      if (from >= 0) return [...new Set([...was, ...order.slice(from, to + 1)])]
      last.current = task.id
      return toggleItem([...was], task.id)
    })
  }

  const any = picked.length > 0
  useEffect(() => {
    if (!any) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[data-popover-open="true"], [role="menu"], [aria-modal="true"]')) return
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return
      setPicked([])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [any])

  return { ...settings, busy, move, chosen, apply, choose, clear: () => setPicked([]), chooseAll: () => setPicked(visible.map((task) => task.id)), totals: all }
}
