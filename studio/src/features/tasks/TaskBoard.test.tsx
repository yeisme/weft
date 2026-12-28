import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { columnLayout } from './boardLayout'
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

/** The sheet with how a board looks. It stays open until something else is pressed. */
async function display() {
  fireEvent.click(await screen.findByTestId('tasks-display-btn'))
  return within(screen.getByTestId('tasks-display-sheet'))
}
async function orderMyself() {
  const sheet = await display()
  fireEvent.click(sheet.getByLabelText('排序'))
  fireEvent.click(screen.getByRole('option', { name: '自己排' }))
}
/** Everything that can be done with a card, from its right-click menu. */
function menuOf(id: string, item: string) {
  fireEvent.contextMenu(screen.getByTestId(id))
  fireEvent.click(within(screen.getByTestId('task-menu')).getByText(item))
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
  useUndoStore.getState().clear()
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
  await orderMyself()
  fireEvent.click(screen.getByLabelText('下移 卡片甲'))
  await waitFor(() => expect(useUndoStore.getState().past).toHaveLength(1))
  expect(calls).toEqual([{ url: '/api/v1/tasks/a:move', body: { status: 'todo', expected_updated_at: task.updated_at } }])
  await useUndoStore.getState().undo()
  expect(calls[1]?.body).toEqual({ status: 'todo', before_id: 'b', expected_updated_at: '2026-12-02T00:00:00Z' })
})

it('keeps a rejected drag out of undo history and targets the hovered card', async () => {
  fail = true
  page()
  await orderMyself()
  const dataTransfer = { setData: vi.fn(), getData: () => 'b' }
  fireEvent.dragStart(screen.getByTestId('kanban-card-b'), { dataTransfer })
  fireEvent.drop(screen.getByTestId('kanban-card-a'), { dataTransfer })
  await waitFor(() => expect(useUIStore.getState().toasts.length).toBeGreaterThan(0))
  expect(calls[0]?.body.before_id).toBe('a')
  expect(useUndoStore.getState().past).toHaveLength(0)
})

it('scopes density, limits and widened columns to the workspace and preserves empty drop targets', async () => {
  const first = page()
  const sheet = await display()
  fireEvent.click(sheet.getByTestId('tasks-compact'))
  fireEvent.change(sheet.getByLabelText('最多 · 待办'), { target: { value: '1' } })
  fireEvent.click(within(screen.getByTestId('kanban-col-review')).getByRole('button', { name: '展开 待审阅' }))
  expect(screen.getByTestId('kanban-count-todo')).toHaveTextContent('2/1')
  expect(screen.getByTestId('kanban-card-a')).not.toHaveAttribute('data-compact')
  first.unmount()

  const second = page()
  expect(await screen.findByTestId('kanban-count-todo')).toHaveTextContent('2/1')
  expect(screen.getByTestId('kanban-card-a')).not.toHaveAttribute('data-compact')
  expect(within(screen.getByTestId('kanban-col-review')).getByRole('button', { name: '收窄 待审阅' })).toBeInTheDocument()
  expect(screen.getByTestId('kanban-quick-add-review')).toBeInTheDocument()
  second.unmount()

  workspace = 'second'
  page()
  expect(await screen.findByTestId('kanban-count-todo')).toHaveTextContent(/^2$/)
  expect(screen.getByTestId('kanban-card-a')).toHaveAttribute('data-compact')
})

it('clears old module links and moves between lanes without dragging', async () => {
  page('swimlane')
  const sheet = await display()
  fireEvent.click(sheet.getByTestId('swimlane-group-topic'))
  menuOf('swimlane-card-a', '换到「发布」')
  await waitFor(() => expect(calls[0]?.body).toEqual({ topic_id: 'beta', module_id: '' }))
  fireEvent.click(sheet.getByTestId('swimlane-group-assignee'))
  menuOf('swimlane-card-a', '换到「Agent」')
  await waitFor(() => expect(calls[1]?.body).toEqual({ assignee_kind: 'agent', assignee_agent_id: 'weft-byok' }))
  fireEvent.click(sheet.getByTestId('swimlane-group-project'))
  menuOf('swimlane-card-a', '换到「短片」')
  await waitFor(() => expect(calls[2]?.body).toEqual({ project_id: 'film' }))
})

it('changes only the chosen tasks that still show under the search', async () => {
  page()
  await screen.findByTestId('kanban-card-a')
  fireEvent.keyDown(document.body, { key: 'a', metaKey: true })
  expect(screen.getByTestId('task-pick-bar')).toHaveAccessibleName('已选 2 个')
  fireEvent.change(screen.getByTestId('tasks-search-input'), { target: { value: '卡片甲' } })
  fireEvent.click(screen.getByTestId('task-pick-priority'))
  fireEvent.click(screen.getByTestId('task-pick-p0'))
  await waitFor(() => expect(screen.queryByTestId('task-pick-bar')).toBeNull())
  expect(calls).toEqual([{ url: '/api/v1/tasks/a', body: { priority: 'p0' } }])
})

it('leaves a read-only board to be looked at: nothing moves, nothing is chosen', async () => {
  useUIStore.setState({ daemonReadonly: true })
  page()
  await orderMyself()
  expect(screen.queryByLabelText('下移 卡片甲')).toBeNull()
  expect(screen.getByTestId('kanban-card-a')).toHaveAttribute('draggable', 'false')
  fireEvent.contextMenu(screen.getByTestId('kanban-card-a'))
  expect(screen.queryByTestId('task-menu')).toBeNull()
  fireEvent.keyDown(document.body, { key: 'a', metaKey: true })
  expect(screen.queryByTestId('task-pick-bar')).toBeNull()
})

it('keeps server order for tied ranks and tolerates corrupt preferences', () => {
  expect([{ ...other, sort_order: 1 }, task].sort(manualOrder)[0].id).toBe('b')
  localStorage.setItem('broken', '{')
  expect(readPreferences('broken').manual).toBe(false)
})

it('hands chosen tasks to an enabled agent or back to a person, clearing the agent id', async () => {
  page()
  await screen.findByTestId('kanban-card-a')
  for (const who of ['agent-editor', 'user']) {
    fireEvent.click(screen.getByRole('button', { name: '卡片甲' }), { metaKey: true })
    fireEvent.click(screen.getByTestId('task-pick-who'))
    expect(screen.queryByTestId('task-pick-agent-disabled')).toBeNull()
    fireEvent.click(screen.getByTestId(`task-pick-${who}`))
    await waitFor(() => expect(screen.queryByTestId('task-pick-bar')).toBeNull())
  }
  expect(calls.map((call) => call.body)).toEqual([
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

it('offers the states in the menu of a card, in both layouts', async () => {
  page()
  await screen.findByTestId('kanban-card-a')
  menuOf('kanban-card-a', '进行中')
  await waitFor(() => expect(calls[0]?.body).toEqual({ status: 'in_progress' }))
  fireEvent.click(screen.getByTestId('tasks-view-btn'))
  fireEvent.click(within(screen.getByTestId('tasks-view-menu')).getByText('泳道'))
  menuOf('swimlane-card-a', '待审阅')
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
