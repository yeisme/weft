import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { useAgentRunStore } from '../../state/agentRunStore'
import { useUIStore } from '../../state/ui'
import { agentPromptLabel } from './agentPromptLabel'
import { sendAgentPrompt } from './FloatingAgentIslandParts'

const initialUI = useUIStore.getState()
const initialRun = useAgentRunStore.getState()
afterEach(() => {
  vi.unstubAllGlobals()
  useUIStore.setState(initialUI, true)
  useAgentRunStore.setState(initialRun, true)
})

it('renders saved and truncated goals without exposing mention links', () => {
  expect(agentPromptLabel('看 @[甲](weft://collection/1) 与 @[乙](weft://prototype/2)')).toBe('看 @甲 与 @乙')
  expect(agentPromptLabel('看 @[甲](weft://asset/part…')).toBe('看 @甲…')
  expect(agentPromptLabel('看 @[乙](weft://pro')).toBe('看 @乙…')
  expect(agentPromptLabel('看 @甲 [链接](https://example.org)')).toBe('看 @甲 [链接](https://example.org)')
})

it('shortens the readable title while keeping the full prompt for sending and retry', async () => {
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id: 'created' }))
    .mockResolvedValueOnce(Response.json({ session: { id: 'created', status: 'running' } }))
  vi.stubGlobal('fetch', fetchMock)
  const qc = new QueryClient()
  const prompt = `看 @[甲](weft://asset/${'a'.repeat(65)}) ${'乙'.repeat(80)}`
  await sendAgentPrompt({
    qc, activeSessionId: null, prompt, skillSlug: null, locale: 'en', queue: false, assetIds: [],
  })
  const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
  expect(bodies[0].title).toBe('看 @甲 ' + '乙'.repeat(55))
  expect(bodies[1].prompt).toBe(prompt)
  const run = useAgentRunStore.getState().runsBySession.created
  expect(run.goal).toBe('看 @甲 ' + '乙'.repeat(80))
  expect(run.lastPrompt).toBe(prompt)
  qc.clear()
})
