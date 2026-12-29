import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { AssetDTO } from '../../api/types.gen'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { canvasViewportStorageKey } from './canvasViewportStore'
import { SpatialCanvas } from './SpatialCanvas'

const node = (over: Partial<CanvasNodeDTO>): CanvasNodeDTO => ({ id: 'n', board_id: 'default', kind: 'note', title: 'Note', body_md: 'words', x: 0, y: 0, w: 260, h: 150, z_index: 1, created_at: '', updated_at: '1', ...over })
const NODES = [
  node({ id: 'group', kind: 'frame', title: 'Group', body_md: '', x: 0, y: 0, w: 700, h: 400 }),
  node({ id: 'one', title: 'One', x: 40, y: 80 }),
  node({ id: 'two', title: 'Two', x: 380, y: 80 }),
  node({ id: 'task', kind: 'task', ref_id: 'tsk', title: 'Task', x: 900, y: 80 }),
  node({ id: 'old', kind: 'asset', ref_id: 'ast_old', title: 'Old', x: 1300, y: 80 }),
]
const TASK: TaskDTO = { id: 'tsk', title: 'Task', status: 'todo', priority: 'p2', assignee_kind: 'user', sort_order: 1, created_at: '', updated_at: '' }
const OLD = { id: 'ast_old', title: 'Old picture', stage: 'spark', rating: 0, tags: [], excerpt: 'Something that was written long ago', blob: { sha256: 's', media_kind: 'document', format: 'md' } } as unknown as AssetDTO

let calls: { method: string; url: string; body?: Record<string, unknown> }[]
const does = { onOpenTask: vi.fn(), onRunAgent: vi.fn(), onToggleTaskDone: vi.fn() }

async function board(readOnly = false) {
  const state = { nodes: NODES.map((item) => ({ ...item })), edges: [] as CanvasEdgeDTO[] }
  calls = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
    calls.push({ method, url, body })
    const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })
    if (url === '/api/v1/canvas/boards/default') return json({ board_id: 'default', ...state })
    if (url === '/api/v1/vault/assets/ast_old') return json(OLD)
    if (method === 'PATCH' && url.startsWith('/api/v1/canvas/nodes/')) {
      const id = url.split('/').pop()
      state.nodes = state.nodes.map((item) => (item.id === id ? { ...item, ...body } : item))
      return json(state.nodes.find((item) => item.id === id))
    }
    if (method === 'POST' && url === '/api/v1/canvas/edges') {
      const edge = { id: 'edge', board_id: 'default', style: 'solid', created_at: '', ...body } as CanvasEdgeDTO
      state.edges.push(edge)
      return json(edge)
    }
    return json({ items: [], boards: [], digests: [], tracks: [] })
  })
  render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <SpatialCanvas tasks={[TASK]} topics={[]} assets={[]} digests={[]} readOnly={readOnly} runningTaskId={null} {...does} onOpenAsset={vi.fn()} onOpenTopic={vi.fn()} onExportedProject={vi.fn()} />
    </QueryClientProvider>,
  )
  await screen.findByTestId('canvas-node-one')
}
const card = (id: string) => screen.getByTestId(`canvas-node-${id}`)
const sent = (method: string, url: string) => calls.filter((call) => call.method === method && call.url === url)
const press = (el: Element, how: Record<string, unknown> = {}) => {
  const at = { button: 0, pointerId: 1, clientX: 50, clientY: 50, ...how }
  fireEvent.pointerDown(el, at)
  fireEvent.pointerUp(el, at)
  fireEvent.click(el, at)
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  localStorage.setItem(canvasViewportStorageKey('default'), JSON.stringify({ v: 1, viewport: { x: 0, y: 0, zoom: 1 } }))
  useUIStore.setState({ toasts: [], daemonReadonly: false })
  for (const fn of Object.values(does)) fn.mockClear()
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear() })

describe('the board by keys', () => {
  it('stops once at each card, and reaches everything else from there', async () => {
    await board()
    for (const { id } of NODES) {
      expect(card(id)).toHaveAttribute('tabindex', '0')
      expect([...card(id).querySelectorAll('button, input, [role="button"]')].filter((el) => el.getAttribute('tabindex') !== '-1')).toEqual([])
    }
  })

  it('writes with Enter on a note, and opens a task with it', async () => {
    await board()
    card('one').focus()
    fireEvent.keyDown(card('one'), { key: 'Enter' })
    const text = await screen.findByTestId('canvas-note-textarea-one')
    await waitFor(() => expect(text).toHaveFocus())
    fireEvent.change(text, { target: { value: 'other words' } })
    fireEvent.keyDown(text, { key: 'Enter', metaKey: true })
    await waitFor(() => expect(sent('PATCH', '/api/v1/canvas/nodes/one')[0]?.body).toEqual({ title: 'One', body_md: 'other words' }))
    fireEvent.keyDown(card('task'), { key: 'Enter' })
    expect(does.onOpenTask).toHaveBeenCalledWith(TASK)
  })

  it('shows everything that can be done with M, and connects two cards without a pointer', async () => {
    await board()
    card('one').focus()
    fireEvent.keyDown(card('one'), { key: 'm' })
    fireEvent.click(screen.getByTestId('context-menu-item-connect'))
    expect(screen.getByTestId('canvas-connect-hint')).toBeInTheDocument()
    card('two').focus()
    fireEvent.keyDown(card('two'), { key: 'Enter' })
    await waitFor(() => expect(sent('POST', '/api/v1/canvas/edges')[0]?.body).toMatchObject({ source_node_id: 'one', target_node_id: 'two' }))
    expect(screen.queryByTestId('canvas-connect-hint')).toBeNull()
  })

  it('gives up a line with Escape', async () => {
    await board()
    fireEvent.keyDown(card('one'), { key: 'm' })
    fireEvent.click(screen.getByTestId('context-menu-item-connect'))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('canvas-connect-hint')).toBeNull()
    expect(sent('POST', '/api/v1/canvas/edges')).toHaveLength(0)
  })

  it('offers nothing that changes a board which can only be read', async () => {
    await board(true)
    fireEvent.keyDown(card('task'), { key: 'm' })
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['打开'])
    fireEvent.keyDown(card('one'), { key: 'ArrowRight' })
    expect(calls.some((call) => call.method !== 'GET')).toBe(false)
  })
})

describe('the board by hand', () => {
  it('chooses with the first tap of a finger, and opens with the second', async () => {
    await board()
    press(card('task'), { pointerType: 'touch' })
    expect(card('task')).toHaveAttribute('data-selected', 'true')
    expect(does.onOpenTask).not.toHaveBeenCalled()
    press(card('task'), { pointerType: 'touch' })
    expect(does.onOpenTask).toHaveBeenCalledTimes(1)
  })

  it('moves the board with a finger that starts on a card, and not the card', async () => {
    await board()
    const stage = screen.getByTestId('spatial-canvas')
    fireEvent.pointerDown(card('two'), { button: 0, pointerId: 1, pointerType: 'touch', clientX: 400, clientY: 100 })
    fireEvent.pointerMove(stage, { pointerId: 1, pointerType: 'touch', clientX: 340, clientY: 90 })
    fireEvent.pointerUp(stage, { pointerId: 1, pointerType: 'touch', clientX: 340, clientY: 90 })
    expect(stage.style.backgroundPosition.startsWith('-60px -10px')).toBe(true)
    expect(card('two')).toHaveStyle({ left: '380px', top: '80px' })
    expect(card('two')).not.toHaveAttribute('data-selected')
  })

  it('zooms with two fingers, around what lies between them', async () => {
    await board()
    const stage = screen.getByTestId('spatial-canvas')
    const finger = (type: string, id: number, x: number, y: number) => act(() => { stage.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'touch', clientX: x, clientY: y })) })
    finger('pointerdown', 1, 100, 200)
    finger('pointerdown', 2, 200, 200)
    finger('pointermove', 1, 50, 200)
    finger('pointermove', 2, 250, 200)
    expect(screen.getByTestId('canvas-zoom-pct')).toHaveTextContent('200%')
    // What lay in the middle at 150 still does.
    expect(stage.style.backgroundPosition.startsWith('-150px -200px')).toBe(true)
    finger('pointerup', 1, 50, 200)
    finger('pointerup', 2, 250, 200)
  })

  it('folds a group with all that is in it, and unfolds it again', async () => {
    await board()
    fireEvent.contextMenu(card('group'), { clientX: 20, clientY: 20 })
    fireEvent.click(screen.getByTestId('context-menu-item-collapse'))
    await waitFor(() => expect(sent('PATCH', '/api/v1/canvas/nodes/group')[0]?.body).toMatchObject({ collapsed: true, meta: { inside: ['one', 'two'] } }))
    await waitFor(() => expect(screen.queryByTestId('canvas-node-one')).toBeNull())
    expect(card('task')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '展开 · Group' }))
    expect(await screen.findByTestId('canvas-node-one')).toBeInTheDocument()
  })

  it('names a group where its name stands', async () => {
    await board()
    fireEvent.doubleClick(screen.getByText('Group'))
    const field = await screen.findByTestId('canvas-group-name-group')
    fireEvent.change(field, { target: { value: 'References' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    fireEvent.blur(field)
    await waitFor(() => expect(sent('PATCH', '/api/v1/canvas/nodes/group')[0]?.body).toMatchObject({ title: 'References' }))
  })
})

it('fetches an asset that is older than the list the page knows, and shows it as the library does', async () => {
  await board()
  await waitFor(() => expect(card('old')).toHaveTextContent('Something that was written long ago'))
  expect(card('old').querySelector('.obj-face')).not.toBeNull()
  expect(sent('GET', '/api/v1/vault/assets/ast_old')).toHaveLength(1)
})
