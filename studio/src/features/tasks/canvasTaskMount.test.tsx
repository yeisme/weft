import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import * as canvas from '../../api/endpoints/canvas'
import * as tasks from '../../api/endpoints/tasks'
import { useSpatialCanvasController } from './useSpatialCanvasController'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it.each([true, false])('retries only the missing placement (already committed: %s)', async (committed) => {
  const qc = new QueryClient()
  const task = { id: 'task-1', title: 'Retry' } as tasks.TaskDTO
  const node = { id: 'node-1', kind: 'task', ref_id: task.id } as canvas.CanvasNodeDTO
  const create = vi.spyOn(tasks, 'createTask').mockResolvedValue(task)
  const mount = vi.spyOn(canvas, 'createCanvasNode').mockRejectedValueOnce(new Error('lost')).mockResolvedValue(node)
  const load = vi.spyOn(canvas, 'getCanvasBoard').mockResolvedValue({ board_id: 'custom', nodes: [], edges: [] })
  const { result } = renderHook(() => useSpatialCanvasController('custom'), {
    wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  })
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  await act(async () => { await result.current.addTaskNodeAt(12, 34) })
  await waitFor(() => expect(result.current.pendingMounts).toHaveLength(1))
  if (committed) load.mockResolvedValue({ board_id: 'custom', nodes: [node], edges: [] })
  await act(async () => { await result.current.retryMount(result.current.pendingMounts[0]) })
  await waitFor(() => expect(result.current.pendingMounts).toHaveLength(0))
  expect(create).toHaveBeenCalledTimes(1)
  expect(mount).toHaveBeenCalledTimes(committed ? 1 : 2)
  expect(mount).toHaveBeenLastCalledWith(expect.objectContaining({ board_id: 'custom', ref_id: task.id, x: 12, y: 34 }))
})

it('restores only placement metadata in the same workspace and user session', async () => {
  const { identityQuery } = await import('../../api/endpoints/auth')
  const { pendingMountKey, rememberTaskMount, restoreMounts, retryTaskMount } = await import('./canvasTaskMount')
  const qc = new QueryClient()
  const identity = { workspace: { id: 'space-a' }, user: { id: 'user-a' }, device_id: 'device-a' } as import('../../api/endpoints/auth').IdentityDTO
  qc.setQueryData(identityQuery.queryKey, identity)
  const key = pendingMountKey(qc, 'default')
  rememberTaskMount(qc, { board_id: 'default', kind: 'task', ref_id: 'task-a', title: 'private', body_md: 'private', x: 4, y: 9 }, key)
  qc.clear()
  expect(restoreMounts(pendingMountKey(qc, 'default'))).toEqual([])
  qc.setQueryData(identityQuery.queryKey, { ...identity, workspace: { id: 'space-b', name: 'B' } })
  expect(restoreMounts(pendingMountKey(qc, 'default'))).toEqual([])
  qc.setQueryData(identityQuery.queryKey, identity)
  const restored = restoreMounts(pendingMountKey(qc, 'default'))
  expect(restored).toEqual([{ board_id: 'default', kind: 'task', ref_id: 'task-a', x: 4, y: 9, w: 268, h: 146 }])
  vi.spyOn(canvas, 'getCanvasBoard').mockResolvedValue({ board_id: 'default', nodes: [], edges: [] })
  vi.spyOn(tasks, 'getTask').mockResolvedValue({ id: 'task-a', title: 'current' } as tasks.TaskDTO)
  const mount = vi.fn().mockResolvedValue(true)
  await retryTaskMount(qc, restored[0], mount)
  expect(mount).toHaveBeenCalledWith(expect.objectContaining({ ref_id: 'task-a', title: 'current' }))
  expect(restoreMounts(key)).toEqual([])
})
