import { useRef, useState } from 'react'
import { moveTask, type TaskMove } from '../../api/endpoints/taskMove'
import { updateTask, type TaskDTO, type UpdateTaskRequest } from '../../api/endpoints/tasks'
import { formatActionError } from '../../api/errorMessage'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { manualOrder, toggleItem, type useTaskBoardPreferences } from './taskBoardPreferences'

type Undo = { id: string; move: TaskMove }
export type TaskBoard = ReturnType<typeof useTaskBoard>

export function useTaskBoard(settings: ReturnType<typeof useTaskBoardPreferences>, all: readonly TaskDTO[], visible: readonly TaskDTO[], readOnly: boolean, invalidate: () => Promise<void>) {
  const { t, locale } = useI18n()
  const push = useUIStore(s => s.pushToast)
  const [undo, setUndo] = useState<Undo | null>(null)
  const [selected, setSelected] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const chosen = visible.filter(item => selected?.includes(item.id))

  async function run(action: () => Promise<void>) {
    if (readOnly || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await action()
    } catch (error) {
      push({ tone: 'error', ...formatActionError(error, t('common.actionFailed')) })
    } finally {
      await invalidate()
      setBusy(false)
      lock.current = false
    }
  }

  function move(task: TaskDTO, patch: UpdateTaskRequest, before?: string) {
    if (task.id === before) return
    const original = all.filter(item => item.status === task.status).sort(manualOrder)
    const next = original[original.findIndex(item => item.id === task.id) + 1]?.id
    if (!Object.keys(patch).length && before === next) return
    void run(async () => {
      const result = await moveTask(task.id, {
        ...patch, status: patch.status ?? task.status, before_id: before, expected_updated_at: task.updated_at,
      })
      setUndo({ id: task.id, move: {
        status: task.status, before_id: next, expected_updated_at: result.updated_at,
        ...(patch.priority !== undefined && { priority: task.priority }),
        ...(patch.topic_id !== undefined && { topic_id: task.topic_id ?? '', module_id: task.module_id ?? '' }),
        ...(patch.project_id !== undefined && { project_id: task.project_id ?? '', source_md_line: task.source_md_line ?? 0 }),
        ...(patch.assignee_kind !== undefined && { assignee_kind: task.assignee_kind, assignee_agent_id: task.assignee_agent_id ?? '' }),
      } })
    })
  }

  function revert() {
    if (undo) void run(async () => {
      await moveTask(undo.id, undo.move)
      setUndo(null)
    })
  }

  function apply(patch: UpdateTaskRequest) {
    if (!chosen.length) return
    void run(async () => {
      const failures: string[] = []
      for (const task of chosen) {
        try {
          await updateTask(task.id, patch)
        } catch {
          failures.push(task.id)
        }
      }
      setUndo(null)
      setSelected(failures.length ? failures : null)
      if (failures.length) push({
        tone: 'error',
        title: locale === 'zh-CN' ? `${failures.length} 项更新失败，已保留选中` : `${failures.length} updates failed and remain selected`,
      })
    })
  }

  return {
    ...settings, busy, move, undo, revert, selected, chosen, apply, setSelected,
    toggle: (id: string) => setSelected(prev => toggleItem(prev ?? [], id)),
    totals: all,
  }
}
