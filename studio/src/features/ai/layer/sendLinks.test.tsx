import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '../../../state/ui'
import { AgentDraftProvider } from '../AgentDraftProvider'
import { splitLinks } from './pasted'
import { useAgentThread } from './useAgentThread'

const LINK = 'https://skillbay.dev/skills'
const run = (session_id: string) => ({
  id: 'rrn_1', session_id, origin: 'composer', status: 'running', phase: 'reading', title: '', question: '', links: [{ url: LINK, title: '', host: 'skillbay.dev', status: 'reading' }],
  steps: [], sources: [], suggestions: [], counts: { read: 0, failed: 0, searches: 0 }, read: false, created_at: '2026-12-26T00:00:00Z', updated_at: '2026-12-26T00:00:00Z',
})

let started: { urls: string[]; session_id?: string }[]
let answer: () => Promise<Response>

beforeEach(() => {
  localStorage.clear()
  started = []
  answer = async () => Response.json({ run: run('ses_new'), merged: false }, { status: 202 })
  useUIStore.setState({ activeSessionId: null, daemonReadonly: false, toasts: [] })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.includes('/research/runs') && init?.method === 'POST') { started.push(JSON.parse(String(init.body))); return answer() }
    if (url.includes('/research/settings')) return Response.json({ auto: true, agent_id: '', provider_id: '', model: '', limits: { max_pages: 12, max_searches: 6, max_minutes: 10 }, choices: [] })
    if (url.includes('/sessions/')) return Response.json({ id: 'ses_new', status: 'running', messages: [] })
    return Response.json({ items: [] })
  })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderHook(() => useAgentThread({}), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><MemoryRouter><AgentDraftProvider>{children}</AgentDraftProvider></MemoryRouter></QueryClientProvider>,
  })
}

const pasted = splitLinks(LINK).links

describe('sending links', () => {
  it('leaves nothing in the box of the conversation it opens', async () => {
    const { result } = open()
    act(() => result.current.draft.setLinks(pasted))
    await waitFor(() => expect(result.current.canSend).toBe(true))
    await act(async () => { await result.current.send() })
    expect(started).toEqual([expect.objectContaining({ urls: [LINK] })])
    expect(result.current.sessionId).toBe('ses_new')
    expect(result.current.draft.links).toEqual([])
    act(() => useUIStore.setState({ activeSessionId: null }))
    expect(result.current.draft.links).toEqual([])
  })

  it('leaves nothing in the box of a conversation that was open already', async () => {
    answer = async () => Response.json({ run: run('ses_old'), merged: false }, { status: 202 })
    useUIStore.setState({ activeSessionId: 'ses_old' })
    const { result } = open()
    act(() => result.current.draft.setLinks(pasted))
    await waitFor(() => expect(result.current.canSend).toBe(true))
    await act(async () => { await result.current.send() })
    expect(started[0].session_id).toBe('ses_old')
    expect(result.current.draft.links).toEqual([])
  })

  it('does not fetch somebody back who went to another conversation in the meantime', async () => {
    let let_go = () => {}
    answer = () => new Promise((resolve) => { let_go = () => resolve(Response.json({ run: run('ses_new'), merged: false }, { status: 202 })) })
    const { result } = open()
    act(() => result.current.draft.setLinks(pasted))
    await waitFor(() => expect(result.current.canSend).toBe(true))
    let sent: Promise<boolean> | undefined
    act(() => { sent = result.current.send() })
    act(() => useUIStore.setState({ activeSessionId: 'ses_other' }))
    await act(async () => { let_go(); await sent })
    expect(result.current.sessionId).toBe('ses_other')
    act(() => useUIStore.setState({ activeSessionId: null }))
    expect(result.current.draft.links).toEqual([])
  })

  it('keeps the links when the run could not start', async () => {
    answer = async () => Response.json({ error: { code: 'INTERNAL', message: 'no' } }, { status: 500 })
    const { result } = open()
    act(() => result.current.draft.setLinks(pasted))
    await waitFor(() => expect(result.current.canSend).toBe(true))
    await act(async () => { await result.current.send() })
    expect(result.current.draft.links).toEqual(pasted)
    expect(result.current.trouble).toMatch(/500/)
  })

  it('says in the box which link is not opened, until something is changed', async () => {
    const why = '192.168.1.1/admin 在本机或内网里，Weft 只打开公开的网页'
    answer = async () => Response.json({ error: { code: 'FORBIDDEN_ORIGIN', message: why } }, { status: 403 })
    const { result } = open()
    act(() => result.current.draft.setLinks(pasted))
    await waitFor(() => expect(result.current.canSend).toBe(true))
    await act(async () => { await result.current.send() })
    expect(result.current.trouble).toBe(why)
    expect(useUIStore.getState().toasts).toEqual([])
    act(() => result.current.draft.setLinks([]))
    expect(result.current.trouble).toBeNull()
  })
})
