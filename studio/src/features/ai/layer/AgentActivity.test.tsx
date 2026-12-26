import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentActivityItem } from '../../../api/endpoints/agentActivity'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { AgentActivity } from './AgentActivity'
import { MobileAgentItem } from './MobileAgentItem'

const item = (over: Partial<AgentActivityItem>): AgentActivityItem => ({
  id: 'one', kind: 'chat', title: '海报的配色', status: 'ok', session_id: 's1', asset_ids: [], needs_you: false, read: true,
  created_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:01:00Z', ...over,
})

function serve(...items: AgentActivityItem[]) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    Response.json(String(url).includes('/agent/activity') ? { items, active: 0, unread: items.filter((i) => !i.read).length } : { items: [] }))
}
const show = (ui: ReactElement) => render(<QueryClientProvider client={createStudioQueryClient()}>{ui}</QueryClientProvider>)
const row = async (title: string) => (await screen.findByText(title)).closest('li')!

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => vi.restoreAllMocks())

describe('what the Agents did', () => {
  it('a report that suggests something waits for nobody', async () => {
    serve(item({ id: 'r', kind: 'research', title: '技能目录', note: '画风库最值得翻', needs_you: true }))
    show(<AgentActivity agents={[]} onOpen={() => {}} />)
    const done = await row('技能目录')
    expect(done).toHaveTextContent('有整理建议 · 画风库最值得翻')
    expect(done).not.toHaveTextContent('等你')
    expect(done).not.toHaveAttribute('data-unread')
    expect(screen.queryByRole('heading', { name: '等你' })).toBeNull()
  })

  it('a report nobody has opened is news, and says how it begins', async () => {
    serve(item({ id: 'r', kind: 'research', title: '技能目录', note: '画风库最值得翻', read: false }))
    show(<AgentActivity agents={[]} onOpen={() => {}} />)
    const fresh = await row('技能目录')
    expect(fresh).toHaveAttribute('data-unread')
    expect(within(fresh).getByText('画风库最值得翻')).toBeInTheDocument()
  })

  it('changes that need an OK are listed first, and stop being news once they were seen', async () => {
    serve(item({ id: 'a', title: '整理标签', needs_you: true }), item({ id: 'b', title: '写标题', note: '三个标题' }))
    show(<AgentActivity agents={[]} onOpen={() => {}} />)
    const open = await row('整理标签')
    expect(open).toHaveTextContent('有改动等你确认')
    expect(open).not.toHaveAttribute('data-unread')
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['等你', '做过'])
  })

  it('names what went wrong, and what is only half done', async () => {
    serve(item({ id: 'a', title: '读一页', kind: 'research', status: 'failed', error: '这个网页打不开' }), item({ id: 'b', title: '读两页', kind: 'research', status: 'partial', note: '只有目录' }))
    show(<AgentActivity agents={[]} onOpen={() => {}} />)
    expect(await row('读一页')).toHaveTextContent('这个网页打不开')
    expect(await row('读两页')).toHaveTextContent('只做完一部分 · 只有目录')
  })
})

describe('opening what was done', () => {
  const Place = () => { const at = useLocation(); return <output>{at.pathname + at.search}</output> }
  const press = async (title: string) => fireEvent.click(within(await row(title)).getAllByRole('button')[0])
  beforeEach(() => useUIStore.setState({ activeSessionId: null }))

  it('goes to the conversation, or to the card when the conversation is gone', async () => {
    serve(item({ id: 'a', title: '聊过的', session_id: 's7' }), item({ id: 'b', title: '只剩卡片', kind: 'research', session_id: '', asset_ids: ['ast 1'] }))
    const opened = vi.fn()
    show(<MemoryRouter initialEntries={['/tasks']}><AgentActivity agents={[]} onOpen={opened} /><Place /></MemoryRouter>)
    await press('聊过的')
    expect(useUIStore.getState().activeSessionId).toBe('s7')
    expect(opened).toHaveBeenCalledTimes(1)
    expect(screen.getByText('/tasks')).toBeInTheDocument()
    await press('只剩卡片')
    expect(screen.getByText('/library?asset=ast+1')).toBeInTheDocument()
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('offers no way to a place that is not there', async () => {
    serve(item({ id: 'a', title: '一次技能', session_id: '' }))
    show(<AgentActivity agents={[]} onOpen={() => {}} />)
    expect(within(await row('一次技能')).getByRole('button')).toBeDisabled()
  })
})

describe('the Agent in the bar of a phone', () => {
  it('does not ask for the person because a report has suggestions', async () => {
    serve(item({ kind: 'research', needs_you: true, read: false }))
    show(<MobileAgentItem />)
    expect(await screen.findByTestId('mobile-agent')).toHaveTextContent('Agent')
    expect(screen.queryByText('等你')).toBeNull()
  })

  it('says so when something stands still until they answer', async () => {
    serve(item({ status: 'running', needs_you: true, read: false }))
    show(<MobileAgentItem />)
    expect(await screen.findByText('等你')).toBeInTheDocument()
  })
})
