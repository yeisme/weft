import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { columnLayout } from './TaskBoardControls'
import { TasksPage } from './TasksPage'
import { manualOrder, readPreferences } from './taskBoardPreferences'

const task: TaskDTO = {
  id: 'a', title: '卡片甲', priority: 'p2', status: 'todo', sort_order: 1, assignee_kind: 'user',
  topic_id: 'alpha', module_id: 'draft', updated_at: '2026-12-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z',
}
const other: TaskDTO = { ...task, id: 'b', title: '卡片乙', sort_order: 2 }
const calls: { url: string; body: Record<string, unknown> }[] = []
let workspace = 'home'
let fail = false

function choose(trigger: HTMLElement, label: string) {
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('option', { name: label }))
}

function page(mode = 'kanban') {
  return render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <MemoryRouter initialEntries={['/tasks?view=' + mode]}>
        <TasksPage/>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  workspace = 'home'
  fail = false
  calls.length = 0
  useUIStore.setState({ daemonReadonly: false, toasts: [] })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (init?.body) {
      const body = JSON.parse(String(init.body))
      calls.push({ url, body })
      if (fail) return Response.json({ error: { code: 'REVISION_CONFLICT', message: 'stale' } }, { status: 412 })
      return Response.json({ ...task, ...body, updated_at: '2026-12-02T00:00:00Z' })
    }
    if (url === '/api/v1/acp/agents') return Response.json({ items: [
      { id: 'editor', slug: 'cut', enabled: true, name: '剪辑' },
      { id: 'disabled', enabled: false, name: '已停用' },
    ] })
    if (url === '/api/v1/auth/me') return Response.json({ workspace: { id: workspace } })
    if (url === '/api/v1/tasks') return Response.json({ items: [task, other] })
    if (url.startsWith('/api/v1/topics')) return Response.json({ items: [{ id: 'alpha', name: '草稿' }, { id: 'beta', name: '发布' }] })
    if (url.startsWith('/api/v1/projects')) return Response.json({ items: [{ id: 'film', title: '短片' }] })
    return Response.json({ items: [], boards: [], digests: [] })
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useUIStore.setState({ daemonReadonly: false })
})

it('moves with the current revision and undoes against the original successor', async () => {
  page()
  choose(await screen.findByLabelText('排序'), '手动排序')
  fireEvent.click(screen.getByLabelText('下移 卡片甲'))
  const undo = await screen.findByText('撤销移动')
  await waitFor(() => expect(undo).toBeEnabled())
  expect(calls).toEqual([{ url: '/api/v1/tasks/a:move', body: { status: 'todo', expected_updated_at: task.updated_at } }])
  fireEvent.click(undo)
  await waitFor(() => expect(calls[1]?.body).toEqual({ status: 'todo', before_id: 'b', expected_updated_at: '2026-12-02T00:00:00Z' }))
})

it('keeps a rejected drag out of undo history and targets the hovered card', async () => {
  fail = true
  page()
  choose(await screen.findByLabelText('排序'), '手动排序')
  const dataTransfer = { setData: vi.fn(), getData: () => 'b' }
  fireEvent.dragStart(screen.getByTestId('kanban-card-b'), { dataTransfer })
  fireEvent.drop(screen.getByTestId('kanban-card-a'), { dataTransfer })
  await waitFor(() => expect(useUIStore.getState().toasts.length).toBeGreaterThan(0))
  expect(calls[0]?.body.before_id).toBe('a')
  expect(screen.queryByText('撤销移动')).toBeNull()
})

it('scopes density, WIP, and expansion to the workspace and preserves empty drop targets', async () => {
  const first = page()
  fireEvent.click(await screen.findByText('紧凑'))
  const col = screen.getByTestId('kanban-col-review')
  fireEvent.click(within(col).getByRole('button', { name: /展开/ }))
  fireEvent.change(screen.getAllByRole('spinbutton', { hidden: true })[0], { target: { value: '1' } })
  expect(screen.getByText('WIP 2/1')).toBeVisible()
  first.unmount()
  const second = page()
  expect(await screen.findByText('舒展')).toBeVisible()
  expect(screen.getByText('WIP 2/1')).toBeVisible()
  expect(within(screen.getByTestId('kanban-col-review')).getByRole('button', { name: /收窄/ })).toBeInTheDocument()
  expect(screen.getByTestId('kanban-quick-add-review')).toBeInTheDocument()
  second.unmount()
  workspace = 'second'
  page()
  expect(await screen.findByText('紧凑')).toBeVisible()
  expect(screen.queryByText('WIP 2/1')).toBeNull()
})

it('clears old module links and moves between project and assignee lanes without dragging', async () => {
  page('swimlane')
  fireEvent.click(await screen.findByTestId('swimlane-group-topic'))
  const move = (value: string) => choose(screen.getByLabelText('移动 卡片甲'), value)
  move('发布')
  await waitFor(() => expect(calls[0]?.body).toEqual({ topic_id: 'beta', module_id: '' }))
  fireEvent.click(screen.getByTestId('swimlane-group-assignee'))
  move('Agent')
  await waitFor(() => expect(calls[1]?.body).toEqual({ assignee_kind: 'agent', assignee_agent_id: 'weft-byok' }))
  fireEvent.click(screen.getByTestId('swimlane-group-project'))
  move('短片')
  await waitFor(() => expect(calls[2]?.body).toEqual({ project_id: 'film' }))
})

it('applies a batch only to selected tasks still visible under the search filter', async () => {
  page()
  fireEvent.click(await screen.findByText('批量编辑'))
  fireEvent.click(screen.getByText(/全选 ·/))
  fireEvent.change(screen.getByTestId('tasks-search-input'), { target: { value: '卡片甲' } })
  choose(screen.getByLabelText('批量修改'), 'P0')
  await screen.findByText('批量编辑')
  expect(calls).toEqual([{ url: '/api/v1/tasks/a', body: { priority: 'p0' } }])
})

it('keeps read-only boards viewable without move and batch actions', async () => {
  useUIStore.setState({ daemonReadonly: true })
  page()
  choose(await screen.findByLabelText('排序'), '手动排序')
  expect(screen.queryByText('批量编辑')).toBeNull()
  expect(screen.queryByLabelText('下移 卡片甲')).toBeNull()
  expect(screen.getByTestId('kanban-card-a')).toHaveAttribute('draggable', 'false')
})

it('keeps server order for tied ranks and tolerates corrupt preferences', () => {
  expect([{ ...other, sort_order: 1 }, task].sort(manualOrder)[0].id).toBe('b')
  localStorage.setItem('broken', '{')
  expect(readPreferences('broken').manual).toBe(false)
})

it('assigns selected tasks to an enabled agent or back to a person, clearing the agent id', async () => {
  page()
  for (const target of ['agent:editor', 'user']) {
    fireEvent.click(await screen.findByText('批量编辑'))
    const select = screen.getByLabelText('批量指派')
    expect(select).toBeDisabled()
    expect(within(select).queryByText('已停用')).toBeNull()
    fireEvent.click(screen.getByLabelText('选择 卡片甲'))
    expect(select).toBeEnabled()
    fireEvent.click(select)
    expect(screen.queryByRole('option', { name: '已停用' })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: target === 'user' ? '我的' : '剪辑' }))
  }
  await screen.findByText('批量编辑')
  expect(calls.map(call => call.body)).toEqual([
    { assignee_kind: 'agent', assignee_agent_id: 'cut' },
    { assignee_kind: 'user', assignee_agent_id: '' },
  ])
})

it('keeps occupied columns readable and accounts for manually expanded empty lanes', () => {
  expect(columnLayout([task]).minWidth).toBe(200 + 132 * 3)
  expect(columnLayout([task], ['review']).minWidth).toBe(200 * 2 + 132 * 2)
  const full = columnLayout([]).minWidth
  expect(full).toBe(200 * 4)
  expect(full + 3 * 12 + 2 * 16 + 216 + 340).toBeLessThanOrEqual(1440)
})

it('offers non-drag moves across status columns in both layouts', async () => {
  page()
  fireEvent.click(await screen.findByTestId('kanban-move-a-in_progress'))
  await waitFor(() => expect(calls[0]?.body).toEqual({ status: 'in_progress' }))
  fireEvent.click(screen.getByTestId('tasks-view-swimlane'))
  choose(screen.getByLabelText('移动 卡片甲'), '待审阅')
  await waitFor(() => expect(calls[1]?.body).toEqual({ status: 'review' }))
})

it('temporarily expands an empty column while dragging and restores its width on cancel', async () => {
  page()
  const grid = await screen.findByTestId('tasks-kanban-board')
  const initial = grid.style.gridTemplateColumns
  const dataTransfer = { setData: vi.fn(), getData: () => 'a' }
  const card = screen.getByTestId('kanban-card-a')
  fireEvent.dragStart(card, { dataTransfer })
  fireEvent.dragOver(screen.getByTestId('kanban-col-review'), { dataTransfer })
  expect(grid.style.gridTemplateColumns).not.toBe(initial)
  fireEvent.dragEnd(card)
  expect(grid.style.gridTemplateColumns).toBe(initial)
})

it('focuses one mobile column and preserves quick entry drafts between statuses', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 767px)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
  page()
  const input = await screen.findByTestId('kanban-quick-add-todo')
  fireEvent.change(input, { target: { value: '检查封面' } })
  fireEvent.click(screen.getByTestId('kanban-focus-review'))
  expect(screen.queryByTestId('kanban-col-todo')).toBeNull()
  expect(screen.getByTestId('kanban-quick-add-review')).toHaveValue('')
  fireEvent.click(screen.getByTestId('kanban-focus-todo'))
  expect(screen.getByTestId('kanban-quick-add-todo')).toHaveValue('检查封面')
})
