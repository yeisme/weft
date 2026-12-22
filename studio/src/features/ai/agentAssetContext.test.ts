import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { useUIStore } from '../../state/ui'
import { collectLiveWorkspaceContext, sendAgentPrompt } from './FloatingAgentIslandParts'

const initial = useUIStore.getState()
afterEach(() => {
  vi.unstubAllGlobals()
  useUIStore.setState(initial, true)
})

it.each([false, true])('clears assets in the serialized prompt (queue=%s)', async (queue) => {
  useUIStore.setState({ selectedAssetId: 'previous' })
  expect(collectLiveWorkspaceContext()?.selected_asset_ids).toEqual(['previous'])
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({ session: { id: 'session', status: 'completed' }, queued: queue }),
  )
  vi.stubGlobal('fetch', fetchMock)
  const qc = new QueryClient()
  const params = { qc, activeSessionId: 'session', prompt: 'next', skillSlug: null, locale: 'en' as const, queue }
  await sendAgentPrompt({ ...params, assetIds: ['explicit'] })
  await sendAgentPrompt({ ...params, assetIds: [], workspaceContext: collectLiveWorkspaceContext({ dismissed: true }) })
  const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
  expect(bodies[0].asset_ids).toEqual(['explicit'])
  expect(bodies[0].workspace_context.selected_asset_ids).toEqual(['explicit'])
  expect(bodies[1].asset_ids).toEqual([])
  expect(bodies[1].workspace_context?.selected_asset_ids ?? []).toEqual([])
  expect(bodies[1].queue).toBe(queue || undefined)
  qc.clear()
})

it('announces a new session before activating it and posting its first prompt', async () => {
  useUIStore.setState({ activeSessionId: null })
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id: 'created' }))
    .mockResolvedValueOnce(Response.json({ session: { id: 'created', status: 'completed' } }))
  vi.stubGlobal('fetch', fetchMock)
  const qc = new QueryClient()
  const onSessionCreated = vi.fn(() => {
    expect(useUIStore.getState().activeSessionId).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  await sendAgentPrompt({
    qc, activeSessionId: null, prompt: 'first', skillSlug: null, locale: 'en',
    queue: false, assetIds: [], onSessionCreated,
  })
  expect(onSessionCreated).toHaveBeenCalledWith('created')
  expect(useUIStore.getState().activeSessionId).toBe('created')
  expect(fetchMock).toHaveBeenCalledTimes(2)
  qc.clear()
})
