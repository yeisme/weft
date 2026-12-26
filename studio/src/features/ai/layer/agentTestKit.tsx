import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { handleSSEPayload } from '../../../api/sse'
import { setStudioLocale } from '../../../i18n'
import { useAgentRunStore } from '../../../state/agentRunStore'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { useUndoStore } from '../../../state/undoStore'
import { AgentDraftProvider } from '../AgentDraftProvider'
import { AgentLayer } from './AgentLayer'

/** What Studio asked the daemon for. `path` carries the query string. */
export interface Call {
  method: string
  path: string
  body?: Record<string, unknown>
}

const RESEARCH_SETTINGS = { auto: false, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 2, max_minutes: 5 }, choices: [] }

/** Answers that keep the Agent running when a test has nothing to say about them. */
function usual({ method, path }: Call): unknown {
  if (path === '/api/v1/research/settings') return RESEARCH_SETTINGS
  if (path.endsWith(':preview')) return { confirmation_required: false }
  if (method === 'POST' && path === '/api/v1/agent/sessions') return { id: 'created', status: 'idle' }
  return { items: [] }
}

/** A daemon that says what the test tells it to, and keeps every question. */
export function fakeDaemon(answer: (call: Call) => unknown = () => undefined) {
  const calls: Call[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const { pathname, search } = new URL(String(input), 'http://weft.test')
    const call: Call = { method: init?.method ?? 'GET', path: pathname + search, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }
    calls.push(call)
    const out = (await answer(call)) ?? usual(call)
    return out instanceof Response ? out.clone() : Response.json(out)
  })
  return {
    calls,
    /** Requests that change something, by the end of their address. */
    sent: (end: string, method = 'POST') => calls.filter((call) => call.method === method && call.path.endsWith(end)),
  }
}

const initialUi = useUIStore.getState()

/** The stores as they are when Studio opens. */
export function resetAgent(locale: 'en' | 'zh-CN' = 'en') {
  localStorage.clear()
  setStudioLocale(locale)
  useAgentRunStore.getState().clearRun()
  useUndoStore.getState().clear()
  useUIStore.setState(initialUi, true)
}

/** Renders inside what every page has: the query cache, the router and the shared drafts. */
export function mount(node: ReactNode, { route = '/library', qc = createStudioQueryClient() } = {}) {
  const view = render(node, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[route]}>
          <AgentDraftProvider>{children}</AgentDraftProvider>
        </MemoryRouter>
      </QueryClientProvider>
    ),
  })
  /** An event of the daemon's live stream. */
  const emit = (type: string, data: object) => act(() => handleSSEPayload(type, JSON.stringify(data), qc))
  return { ...view, qc, emit }
}

/** The sheet over the page. */
export const Sheet = () => <AgentLayer stageRef={{ current: null }} />
