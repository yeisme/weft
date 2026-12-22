import type { QueryClient } from '@tanstack/react-query'
import { identityQuery } from '../../api/endpoints/auth'
import { getTask } from '../../api/endpoints/tasks'
import { getCanvasBoard, type CreateCanvasNodeRequest } from '../../api/endpoints/canvas'

export type TaskMount = CreateCanvasNodeRequest & { board_id: string; kind: 'task'; ref_id: string }
export function pendingMountKey(qc: QueryClient, boardId: string) {
  const identity = qc.getQueryData(identityQuery.queryKey)
  const workspace = identity?.workspace?.id
  const user = identity?.user?.id
  const device = identity?.device_id
  const scope = workspace && user && device ? JSON.stringify([workspace, user, device]) : null
  return ['pendingCanvasTaskMounts', boardId, scope] as const
}

type MountKey = ReturnType<typeof pendingMountKey>

// Store only references and geometry, never task titles or descriptions.
export function restoreMounts(key: MountKey): TaskMount[] {
  if (!key[2]) return []
  try {
    const items: unknown = JSON.parse(sessionStorage.getItem(JSON.stringify(key)) || '[]')
    if (!Array.isArray(items)) return []
    return items.flatMap((item): TaskMount[] =>
      typeof item?.ref_id === 'string' && item.ref_id && Number.isFinite(item.x) && Number.isFinite(item.y)
        ? [{ board_id: key[1], kind: 'task', ref_id: item.ref_id, x: item.x, y: item.y, w: 268, h: 146 }]
        : [],
    )
  } catch {
    return []
  }
}

function storeMounts(qc: QueryClient, key: MountKey, items: TaskMount[]) {
  qc.setQueryData(key, items)
  if (!key[2]) return
  try {
    if (items.length) sessionStorage.setItem(JSON.stringify(key), JSON.stringify(items.map(({ ref_id, x, y }) => ({ ref_id, x, y }))))
    else sessionStorage.removeItem(JSON.stringify(key))
  } catch {
    // Storage can be unavailable. The in-memory retry remains usable.
  }
}

export function rememberTaskMount(qc: QueryClient, request: TaskMount, key: MountKey) {
  const items = qc.getQueryData<TaskMount[]>(key) ?? restoreMounts(key)
  storeMounts(qc, key, [...items.filter((item) => item.ref_id !== request.ref_id), request])
}

// A lost response may hide a committed write. Check the server before posting again.
export async function retryTaskMount(
  qc: QueryClient,
  request: TaskMount,
  addNode: (request: TaskMount) => Promise<unknown>,
) {
  const key = pendingMountKey(qc, request.board_id)
  const board = await getCanvasBoard(request.board_id)
  const exists = board.nodes.some((node) => node.kind === 'task' && node.ref_id === request.ref_id)
  if (!exists) {
    const task = key[2] ? await getTask(request.ref_id) : null
    if (key[2] !== pendingMountKey(qc, request.board_id)[2] || (key[2] && task?.id !== request.ref_id)) {
      throw new Error('Task scope changed')
    }
    const placement = task ? { ...request, title: task.title, body_md: task.description_md } : request
    if (!(await addNode(placement))) return
  }
  const items = qc.getQueryData<TaskMount[]>(key) ?? []
  storeMounts(qc, key, items.filter((item) => item.ref_id !== request.ref_id))
}
