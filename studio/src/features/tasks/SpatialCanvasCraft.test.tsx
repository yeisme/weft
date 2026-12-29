import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore, type UndoEntryInput } from '../../state/undoStore'
import { mount, resetAgent, Sheet } from '../ai/layer/agentTestKit'
import { CanvasBoardSelector, resolveCanvasBoardMeta } from './CanvasBoardSelector'
import { CanvasJsonPreview } from './CanvasJsonPreview'
import { CANVAS_ENTITY_MIME } from './canvasEntityPayload'
import { SpatialCanvas } from './SpatialCanvas'
import { TasksPage } from './TasksPage'
import { canvasViewportStorageKey } from './canvasViewportStore'

const BOARD_NODES: CanvasNodeDTO[] = [
  {
    id: 'n_frame',
    board_id: 'default',
    kind: 'frame',
    ref_id: '',
    title: 'Frame',
    body_md: '',
    x: 0,
    y: 0,
    w: 520,
    h: 420,
    color: 'mist',
    collapsed: false,
    z_index: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 'n_child',
    board_id: 'default',
    kind: 'note',
    ref_id: '',
    title: 'Child note',
    body_md: 'inside the frame',
    x: 64,
    y: 96,
    w: 240,
    h: 150,
    color: 'ochre',
    collapsed: false,
    z_index: 2,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 'n_free',
    board_id: 'default',
    kind: 'note',
    ref_id: '',
    title: 'Free note',
    body_md: 'outside',
    x: 900,
    y: 640,
    w: 240,
    h: 150,
    color: 'sage',
    collapsed: false,
    z_index: 3,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

const BOARD_EDGES: CanvasEdgeDTO[] = [
  {
    id: 'e_1',
    board_id: 'default',
    source_node_id: 'n_child',
    target_node_id: 'n_free',
    label: 'next',
    style: 'solid',
    created_at: '2026-12-08T00:00:00Z',
  },
]

interface RecordedCall {
  method: string
  url: string
  body?: unknown
}

interface BoardState {
  nodes: CanvasNodeDTO[]
  edges: CanvasEdgeDTO[]
}

/** Mutable board so refetches after a mutation return the mutated geometry (no snap-back). */
function setupFetch(calls: RecordedCall[], board: BoardState = { nodes: [...BOARD_NODES], edges: [...BOARD_EDGES] }) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method || 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (method !== 'GET') calls.push({ method, url, body })
    const json = (payload: unknown, status = 200) =>
      new Response(JSON.stringify(payload), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })

    if (url.startsWith('/api/v1/auth/status')) {
      return json({ auth_required: false, authenticated: true, readonly_mode: false })
    }
    if (url === '/api/v1/canvas/boards' && method === 'GET') {
      return json({
        boards: [
          { board_id: 'default', node_count: 3, edge_count: 1, updated_at: '2026-12-08T00:00:00Z' },
        ],
      })
    }
    if (url === '/api/v1/canvas/boards/default' && method === 'GET') {
      return json({ board_id: 'default', nodes: board.nodes, edges: board.edges })
    }
    if (url === '/api/v1/canvas/nodes:batch-layout' && method === 'POST') {
      const items = (body?.items ?? []) as Array<Partial<CanvasNodeDTO> & { id: string }>
      board.nodes = board.nodes.map((n) => {
        const hit = items.find((i) => i.id === n.id)
        return hit ? { ...n, ...hit } : n
      })
      return json({ updated: items.length, nodes: board.nodes })
    }
    if (url === '/api/v1/canvas/nodes' && method === 'POST') {
      return json({ ...BOARD_NODES[1], id: 'n_recreated', ...body }, 201)
    }
    if (url.startsWith('/api/v1/canvas/nodes/') && method === 'DELETE') {
      const deleted = url.split('/').pop()
      board.nodes = board.nodes.filter((n) => n.id !== deleted)
      return json({ deleted })
    }
    if (url.startsWith('/api/v1/canvas/nodes/') && method === 'PATCH') {
      return json({ ...BOARD_NODES[1], ...body })
    }
    if (url === '/api/v1/canvas/edges' && method === 'POST') {
      return json({ ...BOARD_EDGES[0], id: 'e_recreated', ...body }, 201)
    }
    if (url.startsWith('/api/v1/canvas/edges/') && method === 'DELETE') {
      const deleted = url.split('/').pop()
      board.edges = board.edges.filter((e) => e.id !== deleted)
      return json({ deleted })
    }
    if (url === '/api/v1/canvas/boards/default:export-project' && method === 'POST') {
      return json(
        {
          project: { id: 'prj_1', title: 'Blueprint' },
          linked_asset_count: 2,
          markdown: '# Blueprint\n',
        },
        201,
      )
    }
    if (url.startsWith('/api/v1/topics')) return json({ items: [] })
    if (url === '/api/v1/research/settings') {
      return json({ auto: false, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 2, max_minutes: 5 }, choices: [] })
    }
    return json({ items: [], digests: [] })
  })
}

function renderCanvas() {
  const qc = createStudioQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <SpatialCanvas
        boardId="default"
        boardTitle="Main Spatial Canvas"
        tasks={[]}
        topics={[]}
        assets={[]}
        digests={[]}
        readOnly={false}
        runningTaskId={null}
        onToggleTaskDone={vi.fn()}
        onRunAgent={vi.fn()}
        onOpenTask={vi.fn()}
        onOpenAsset={vi.fn()}
        onOpenTopic={vi.fn()}
        onExportedProject={vi.fn()}
      />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  window.localStorage.clear()
  useUndoStore.setState({ past: [], future: [], busy: false })
  useUIStore.setState({
    theme: 'light',
    toasts: [],
    stagedDispatch: null,
    daemonReadonly: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('Phase 3A canvas craft regressions', () => {
  it('#6 restores the per-board viewport from the versioned key on open', async () => {
    window.localStorage.setItem(
      canvasViewportStorageKey('default'),
      JSON.stringify({ v: 1, viewport: { x: 128, y: 64, zoom: 1.5 } }),
    )
    setupFetch([])
    renderCanvas()

    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_free')).toBeInTheDocument()
    })
    const stage = screen.getByTestId('spatial-canvas')
    // The grid gradient is pinned to the viewport, so its background position proves the restore.
    expect(stage.style.backgroundPosition).toBe('128px 64px, 128px 64px')
    expect(screen.getByTestId('canvas-zoom-pct')).toHaveTextContent('150%')
  })

  it('#6 persists a new pan under the same key for this board only', async () => {
    setupFetch([])
    renderCanvas()
    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_free')).toBeInTheDocument()
    })

    const stage = screen.getByTestId('spatial-canvas')
    const [startX, startY] = stage.style.backgroundPosition.split(',')[0].split(' ').map(parseFloat)

    fireEvent.pointerDown(stage, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(stage, { clientX: 74, clientY: 42 })
    fireEvent.pointerUp(stage, { clientX: 74, clientY: 42 })

    await waitFor(
      () => {
        const raw = window.localStorage.getItem(canvasViewportStorageKey('default'))
        expect(raw).toBeTruthy()
        const parsed = JSON.parse(raw!) as { v: number; viewport: { x: number; y: number } }
        expect(parsed.v).toBe(1)
        expect(parsed.viewport.x).toBe(startX + 64)
        expect(parsed.viewport.y).toBe(startY + 32)
      },
      { timeout: 2000 },
    )
  })

  it('#3/#5 Delete removes the selected card group, toasts, and undoes through the shared store', async () => {
    const calls: RecordedCall[] = []
    setupFetch(calls)
    const undoEvents: UndoEntryInput[] = []
    const onUndo = (e: Event) => undoEvents.push((e as CustomEvent<UndoEntryInput>).detail)
    window.addEventListener('weft:register-undo', onUndo)

    renderCanvas()
    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_frame')).toBeInTheDocument()
    })

    fireEvent.pointerDown(screen.getByTestId('canvas-node-n_frame'), { button: 0, clientX: 20, clientY: 20 })
    fireEvent.pointerUp(window, { clientX: 20, clientY: 20 })
    fireEvent.pointerDown(screen.getByTestId('canvas-node-n_child'), {
      button: 0,
      shiftKey: true,
      clientX: 90,
      clientY: 120,
    })
    fireEvent.pointerUp(window, { clientX: 90, clientY: 120 })
    fireEvent.keyDown(window, { key: 'Delete' })

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/canvas/nodes/n_frame')).toBe(true)
      expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/canvas/nodes/n_child')).toBe(true)
    })
    const toasts = useUIStore.getState().toasts
    expect(toasts.length).toBeGreaterThan(0)
    expect(toasts.some((t) => t.title.includes('2') || Boolean(t.description))).toBe(true)

    const deleteEntry = undoEvents.find((e) => e.scope === 'canvas')
    expect(deleteEntry).toBeDefined()
    expect(useUndoStore.getState().past.at(-1)?.scope).toBe('canvas')

    // Undo travels through the shared undo store and recreates the cards.
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v1/canvas/nodes')).toBe(true)
    })
    window.removeEventListener('weft:register-undo', onUndo)
  })

  it('#3 ignores Delete/Backspace while the sticky-note editor owns the caret', async () => {
    const calls: RecordedCall[] = []
    setupFetch(calls)
    renderCanvas()
    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_child')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('canvas-note-view-n_child'))
    const body = screen.getByTestId('canvas-note-textarea-n_child') as HTMLTextAreaElement
    body.focus()
    fireEvent.keyDown(body, { key: 'Backspace' })
    fireEvent.keyDown(body, { key: 'Delete' })
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0)

    const title = screen.getByTestId('canvas-note-title-n_child') as HTMLInputElement
    title.focus()
    fireEvent.keyDown(title, { key: 'Backspace' })
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0)
  })

  it('#9 keyboard users can select a card with Tab/focus and move it a grid cell at a time', async () => {
    const calls: RecordedCall[] = []
    setupFetch(calls)
    renderCanvas()
    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_free')).toBeInTheDocument()
    })

    const card = screen.getByTestId('canvas-node-n_free')
    fireEvent.focus(card)
    fireEvent.keyDown(card, { key: 'ArrowRight' })

    await waitFor(() => {
      expect(card).toHaveStyle({ left: '916px', top: '640px' })
    })
    fireEvent.keyDown(card, { key: 'ArrowDown', shiftKey: true })
    await waitFor(() => {
      expect(card).toHaveStyle({ left: '916px', top: '704px' })
    })
    await waitFor(() => {
      const layout = calls.find((c) => c.url === '/api/v1/canvas/nodes:batch-layout')
      expect(layout).toBeDefined()
      expect((layout!.body as { items: Array<{ id: string; x: number }> }).items).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'n_free', x: 916 })]),
      )
    })
    expect(useUndoStore.getState().past.at(-1)?.scope).toBe('canvas')
  })

  it('#4 an edge click only selects it; removal needs the explicit delete affordance and is undoable', async () => {
    const calls: RecordedCall[] = []
    setupFetch(calls)
    const undoEvents: UndoEntryInput[] = []
    const onUndo = (e: Event) => undoEvents.push((e as CustomEvent<UndoEntryInput>).detail)
    window.addEventListener('weft:register-undo', onUndo)

    renderCanvas()
    await waitFor(() => {
      expect(screen.getByTestId('canvas-edge-e_1')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('canvas-edge-e_1'))
    expect(screen.getByTestId('canvas-edge-selected-e_1')).toBeInTheDocument()
    expect(screen.getByTestId('canvas-edge-selected-hint')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)

    const deleteBtn = screen.getByTestId('canvas-edge-delete-e_1')
    expect(deleteBtn).toHaveAttribute('aria-label')
    expect(deleteBtn.getAttribute('tabindex')).toBe('0')

    fireEvent.click(deleteBtn)
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/canvas/edges/e_1')).toBe(true)
    })
    expect(undoEvents.some((e) => e.label.length > 0)).toBe(true)
    expect(useUndoStore.getState().past.at(-1)?.scope).toBe('canvas')

    await act(async () => {
      await useUndoStore.getState().undo()
    })
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v1/canvas/edges')).toBe(true)
    })
    window.removeEventListener('weft:register-undo', onUndo)
  })

  it('#2 a drag that is cancelled mid-flight commits cleanly instead of stranding the canvas', async () => {
    const calls: RecordedCall[] = []
    setupFetch(calls)
    renderCanvas()
    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_free')).toBeInTheDocument()
    })

    const stage = screen.getByTestId('spatial-canvas')
    const card = screen.getByTestId('canvas-node-n_free')
    fireEvent.pointerDown(card, { button: 0, clientX: 300, clientY: 300 })
    fireEvent.pointerMove(stage, { clientX: 340, clientY: 300 })
    // Moved right by roughly the drag delta (smart guides may nudge the final grid position).
    expect(parseFloat(card.style.left)).toBeGreaterThan(900)

    fireEvent.pointerCancel(stage, { clientX: 340, clientY: 300 })
    // The cancelled drag still commits its geometry exactly once…
    await waitFor(() => {
      expect(calls.filter((c) => c.url === '/api/v1/canvas/nodes:batch-layout')).toHaveLength(1)
    })
    // …and the canvas is no longer in a dragging state.
    fireEvent.pointerMove(stage, { clientX: 500, clientY: 500 })
    fireEvent.pointerUp(stage, { clientX: 500, clientY: 500 })
    expect(calls.filter((c) => c.url === '/api/v1/canvas/nodes:batch-layout')).toHaveLength(1)
    expect(screen.queryByTestId('canvas-smart-guides')).not.toBeInTheDocument()
  })

  it('#8 the toolbar turns the board into a document, and none of its tools is a filled button', async () => {
    const calls: RecordedCall[] = []
    setupFetch(calls)
    const onExportedProject = vi.fn()
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <SpatialCanvas
          boardId="default"
          boardTitle="Main Spatial Canvas"
          tasks={[]}
          topics={[]}
          assets={[]}
          digests={[]}
          readOnly={false}
          runningTaskId={null}
          onToggleTaskDone={vi.fn()}
          onRunAgent={vi.fn()}
          onOpenTask={vi.fn()}
          onOpenAsset={vi.fn()}
          onOpenTopic={vi.fn()}
          onExportedProject={onExportedProject}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_free')).toBeInTheDocument()
    })
    const cta = await screen.findByTestId('canvas-next-step-btn')
    expect(cta).not.toBeDisabled()
    expect(cta).toHaveTextContent('写成文档')
    // The one filled button of the window makes something new. It is not on the board.
    expect(screen.getByTestId('canvas-toolbar').querySelectorAll('.at-ink')).toHaveLength(0)

    fireEvent.click(cta)
    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'POST' && c.url === '/api/v1/canvas/boards/default:export-project'),
      ).toBe(true)
      expect(onExportedProject).toHaveBeenCalledWith('prj_1')
    })
  })
})

describe('M24 Canvas Pro rich rendering, mentions, entity drag & project binding', () => {
  it('renders structured JSON comparison matrix & weft-ui mini-cards with source toggle and zero border-dashed', () => {
    const jsonPayload = JSON.stringify({
      title: '本地存储 vs 云端存储',
      metrics: [
        { label: '数据安全性', local: '高', cloud: '中' },
        { label: '离线可用性', local: '完全支持', cloud: '受限' },
      ],
    })
    const { container } = render(<CanvasJsonPreview code={jsonPayload} lang="json" />)
    expect(screen.getByTestId('canvas-json-card')).toHaveTextContent('本地存储 vs 云端存储')
    expect(screen.getByTestId('canvas-json-card')).toHaveTextContent('数据安全性')
    expect(screen.getByTestId('canvas-json-card')).toHaveTextContent('完全支持')
    expect(container.querySelector('.border-dashed')).toBeNull()

    fireEvent.click(screen.getByTestId('canvas-json-toggle'))
    expect(screen.getByTestId('canvas-json-source')).toHaveTextContent('本地存储 vs 云端存储')
    fireEvent.click(screen.getByTestId('canvas-json-toggle'))
    expect(screen.getByTestId('canvas-json-card')).toBeInTheDocument()

    const weftUiPayload = JSON.stringify({
      type: 'metrics',
      title: '核心指标',
      items: [{ label: 'Retention', value: '94%', delta: '+6%' }],
    })
    render(<CanvasJsonPreview code={weftUiPayload} lang="weft-ui" />)
    expect(screen.getByText('核心指标')).toBeInTheDocument()
    expect(screen.getByText('94%')).toBeInTheDocument()
  })

  it('renders note view mode with JSON preview + clickable entity chips, and enters inline edit mode with @ / mention popover', async () => {
    const onOpenAsset = vi.fn()
    const onOpenTask = vi.fn()
    const richNodes: CanvasNodeDTO[] = [
      {
        id: 'n_rich',
        board_id: 'default',
        kind: 'note',
        title: 'Architecture Note',
        body_md: [
          '参考素材 @[暖纸风格稿](weft://asset/ast_1)，见 @[Review layout](weft://task/tsk_1)',
          '',
          '```json',
          '{"title":"存储对比","metrics":[{"label":"安全性","local":"高","cloud":"中"}]}',
          '```',
        ].join('\n'),
        x: 40,
        y: 40,
        w: 300,
        h: 240,
        color: 'ochre',
        z_index: 1,
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
      {
        id: 'n_task_1',
        board_id: 'default',
        kind: 'task',
        ref_id: 'tsk_1',
        title: 'Task card',
        x: 380,
        y: 40,
        w: 260,
        h: 150,
        z_index: 2,
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
      {
        id: 'n_asset_doc',
        board_id: 'default',
        kind: 'asset',
        ref_id: 'ast_1',
        title: 'Asset summary card',
        x: 680,
        y: 40,
        w: 260,
        h: 150,
        z_index: 3,
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
    ]
    const tasks: TaskDTO[] = [
      {
        id: 'tsk_1',
        title: 'Review layout',
        description_md: 'Check @[暖纸风格稿](weft://asset/ast_1) before ship',
        status: 'todo',
        priority: 'p1',
        assignee_kind: 'user',
        sort_order: 1,
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
    ]
    const assets: AssetDTO[] = [
      {
        id: 'ast_1',
        blob_sha256: 'sha_1',
        title: '暖纸风格稿',
        summary: 'See @[Review layout](weft://task/tsk_1) for details',
        stage: 'curated',
        source_type: 'local',
        rating: 5,
        rights: 'internal',
        sensitivity: 'normal',
        qa_status: 'approved',
        revision: 1,
        blob: {
          sha256: 'sha_1',
          mime: 'text/markdown',
          size: 120,
          media_kind: 'document',
          created_at: '2026-12-08T00:00:00Z',
        },
        tags: [],
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
    ]

    const calls: RecordedCall[] = []
    setupFetch(calls, { nodes: richNodes, edges: [] })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <SpatialCanvas
          boardId="default"
          boardTitle="Main"
          tasks={tasks}
          topics={[]}
          assets={assets}
          digests={[]}
          readOnly={false}
          runningTaskId={null}
          onToggleTaskDone={vi.fn()}
          onRunAgent={vi.fn()}
          onOpenTask={onOpenTask}
          onOpenAsset={onOpenAsset}
          onOpenTopic={vi.fn()}
          onExportedProject={vi.fn()}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-note-view-n_rich')).toBeInTheDocument()
    })
    // Default View Mode: zero textarea, renders JSON mini-card + live asset chips
    expect(screen.queryByTestId('canvas-note-textarea-n_rich')).not.toBeInTheDocument()
    expect(screen.getByTestId('canvas-json-card')).toHaveTextContent('存储对比')
    const chips = screen.getAllByTestId('weft-asset-chip-ast_1')
    expect(chips.length).toBeGreaterThanOrEqual(2) // note card + task card
    fireEvent.click(chips[0])
    expect(onOpenAsset).toHaveBeenCalledWith('ast_1')

    // What is on the board is the file itself, as the library shows it, and not a summary of it in a card
    expect(screen.getByTestId('canvas-node-n_asset_doc').querySelector('.obj-face')).not.toBeNull()
    const taskChip = screen.getByTestId('weft-task-chip-tsk_1')
    fireEvent.click(taskChip)
    expect(onOpenTask).toHaveBeenCalledWith(tasks[0])

    // Click note body -> enters inline edit mode with MarkdownMentionPopover wired for / & @
    fireEvent.click(screen.getByTestId('canvas-note-view-n_rich'))
    const textarea = screen.getByTestId('canvas-note-textarea-n_rich') as HTMLTextAreaElement
    expect(textarea).toBeInTheDocument()

    // Trigger `/` slash popover inside sticky note editor
    fireEvent.change(textarea, { target: { value: '/', selectionStart: 1 } })
    textarea.setSelectionRange(1, 1)
    fireEvent.input(textarea)
    await waitFor(() => {
      expect(screen.getByTestId('markdown-mention-popover')).toHaveAttribute('data-mode', 'slash')
    })

    // Blur returns to View Mode and commits patch
    fireEvent.blur(textarea)
    await waitFor(() => {
      expect(screen.queryByTestId('canvas-note-textarea-n_rich')).not.toBeInTheDocument()
      expect(screen.getByTestId('canvas-note-view-n_rich')).toBeInTheDocument()
    })
  })

  it('lets a card be dragged out, or sent to the Agent, which opens holding what it says and sends nothing', async () => {
    const calls: RecordedCall[] = []
    setupFetch(calls)
    resetAgent()
    setStudioLocale('zh-CN')
    mount(
      <>
        <SpatialCanvas
          boardId="default"
          boardTitle="Main Spatial Canvas"
          tasks={[]}
          topics={[]}
          assets={[]}
          digests={[]}
          readOnly={false}
          runningTaskId={null}
          onToggleTaskDone={vi.fn()}
          onRunAgent={vi.fn()}
          onOpenTask={vi.fn()}
          onOpenAsset={vi.fn()}
          onOpenTopic={vi.fn()}
          onExportedProject={vi.fn()}
        />
        <Sheet />
      </>,
      { route: '/tasks' },
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-n_child')).toBeInTheDocument()
    })

    const dragHandle = screen.getByTestId('canvas-node-drag-entity-n_child')
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    fireEvent.dragStart(dragHandle, { dataTransfer })
    expect(dataTransfer.setData).toHaveBeenCalledWith(
      CANVAS_ENTITY_MIME,
      expect.stringContaining('"id":"n_child"'),
    )
    expect(dataTransfer.setData).toHaveBeenCalledWith(
      CANVAS_ENTITY_MIME,
      expect.stringContaining('"sectionMarkdown":"## Child note\\n\\ninside the frame"'),
    )

    expect(screen.getByTestId('agent-layer')).toHaveAttribute('data-view', 'box')
    fireEvent.click(screen.getByTestId('canvas-node-more-n_child'))
    fireEvent.click(screen.getByTestId('context-menu-item-send-to-agent'))
    await waitFor(() => expect(screen.getByTestId('agent-layer')).toHaveAttribute('data-view', 'thread'))
    await waitFor(() =>
      expect((screen.getByTestId('floating-agent-input') as HTMLTextAreaElement).value).toContain('inside the frame'),
    )
    // Waiting in the box for the person to send it.
    expect(calls.filter((c) => c.url.startsWith('/api/v1/agent/'))).toHaveLength(0)
  })

  it('names the board of a document, lists it among the boards, and leads from its tasks to the document', async () => {
    const projects: CreatorProjectDTO[] = [
      {
        id: 'prj_24',
        slug: 'prj-24',
        title: 'M24 Spatial Craft',
        summary: 'Design manifesto',
        stage: 'building',
        markdown_doc: '# M24',
        license_tier: 'free',
        price_cents: 0,
        currency: 'USD',
        sales_count: 0,
        revenue_cents: 0,
        export_count: 0,
        revision: 1,
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
    ]
    const topics: TopicDTO[] = [
      {
        id: 'top_24',
        slug: 'top-24',
        name: 'Editorial Grids',
        status: 'active',
        sort_order: 1,
        color: '#5e6fb5',
        modules: [],
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
    ]

    const meta = resolveCanvasBoardMeta('project:prj_24', topics, '主空间画布', projects)
    expect(meta.kind).toBe('project')
    expect(meta.projectId).toBe('prj_24')
    expect(meta.label).toBe('M24 Spatial Craft')

    const onSelectBoard = vi.fn()
    render(
      <CanvasBoardSelector
        activeBoardId="project:prj_24"
        boards={[]}
        topics={topics}
        projects={projects}
        readOnly={false}
        onSelectBoard={onSelectBoard}
      />,
    )
    expect(screen.getByTestId('canvas-board-current-name')).toHaveTextContent('M24 Spatial Craft')
    fireEvent.click(screen.getByTestId('canvas-board-selector-btn'))
    expect(screen.getByTestId('canvas-board-option-project:prj_24')).toHaveTextContent('M24 Spatial Craft')
    cleanup()

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      const json = (payload: unknown) =>
        new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (url === '/api/v1/tasks') return json({ items: [] })
      if (url === '/api/v1/topics') return json({ items: topics })
      if (url.startsWith('/api/v1/projects')) return json({ items: projects })
      if (url === '/api/v1/canvas/boards') {
        return json({ boards: [{ board_id: 'project:prj_24', node_count: 1, edge_count: 0, updated_at: '' }] })
      }
      if (url.startsWith('/api/v1/canvas/boards/project%3Aprj_24')) {
        return json({ board_id: 'project:prj_24', nodes: [], edges: [] })
      }
      if (url === '/api/v1/acp/agents') return json({ items: [] })
      if (url.startsWith('/api/v1/vault/assets')) return json({ items: [] })
      if (url.startsWith('/api/v1/research/digests')) return json({ digests: [] })
      return json({ items: [] })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks?board=project%3Aprj_24']}>
          <TasksPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('canvas-board-current-name')).toHaveTextContent('M24 Spatial Craft'))
    // The same place as a list has the way to the document behind its name.
    fireEvent.click(screen.getByTestId('tasks-view-btn'))
    fireEvent.click(within(screen.getByTestId('tasks-view-menu')).getByText('时间线'))
    fireEvent.click(await screen.findByTestId('page-title-menu'))
    expect(within(screen.getByTestId('page-title-menu-items')).getByText('打开文档')).toBeInTheDocument()
  })
})
