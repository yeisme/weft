import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { PAPER_SWATCHES } from '../../design/swatches'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import type { WeftUndoEventDetail } from '../vault/undoEvent'

const MOCK_TOPICS = [
  {
    id: 'top_swiss',
    slug: 'swiss-design',
    name: '瑞士暖纸设计体系',
    description: '统一圆角、细边与字体排印规则',
    color: '#2563eb',
    status: 'active',
    tags: ['design', 'swiss'],
    sort_order: 1,
    modules: [
      {
        id: 'mod_grid',
        topic_id: 'top_swiss',
        name: '栅格与令牌规范',
        kind: 'design',
        status: 'active',
        sort_order: 1,
        tags: ['design'],
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
    ],
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

const MOCK_DEFAULT_BOARD = {
  board_id: 'default',
  nodes: [
    {
      id: 'cn_frame_1',
      board_id: 'default',
      kind: 'frame',
      ref_id: 'top_swiss',
      title: '瑞士暖纸分组框',
      body_md: '',
      x: 48,
      y: 48,
      w: 560,
      h: 320,
      color: 'blue',
      collapsed: false,
      z_index: 1,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    },
    {
      id: 'cn_note_1',
      board_id: 'default',
      kind: 'note',
      ref_id: '',
      title: '瑞士排印便签',
      body_md: '核对 16px 吸附节奏',
      x: 420,
      y: 160,
      w: 248,
      h: 168,
      color: 'amber',
      collapsed: false,
      z_index: 2,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    },
  ],
  edges: [],
}

const MOCK_HYDRATED_TOPIC_BOARD = {
  board_id: 'topic:top_swiss',
  created_count: 2,
  nodes: [
    {
      id: 'cn_top_frame',
      board_id: 'topic:top_swiss',
      kind: 'frame',
      ref_id: 'top_swiss',
      title: '瑞士暖纸设计体系',
      body_md: '话题总览',
      x: 64,
      y: 64,
      w: 480,
      h: 300,
      color: 'blue',
      collapsed: false,
      z_index: 1,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    },
    {
      id: 'cn_top_mod',
      board_id: 'topic:top_swiss',
      kind: 'note',
      ref_id: 'mod_grid',
      title: '栅格与令牌规范',
      body_md: '模块设计要点',
      x: 96,
      y: 128,
      w: 248,
      h: 168,
      color: 'sage',
      collapsed: false,
      z_index: 2,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    },
  ],
  edges: [],
}

const MOCK_EXPORTED_PROJECT = {
  id: 'prj_canvas_1',
  slug: 'main-spatial-canvas',
  title: '主空间画布蓝图',
  summary: '从空间画布导出的可执行蓝图',
  stage: 'building',
  markdown_doc: '# 主空间画布蓝图\n',
  assets: [],
  created_at: '2026-12-08T00:00:00Z',
  updated_at: '2026-12-08T00:00:00Z',
}

interface RecordedCall {
  method: string
  url: string
  body?: unknown
}

function setupM14FetchMock(calls: RecordedCall[], failHydration = false) {
  let noteCounter = 0
  let defaultNodes = [...MOCK_DEFAULT_BOARD.nodes]
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method || 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, url, body })

    if (url.startsWith('/api/v1/auth/status')) {
      return new Response(
        JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/v1/canvas/boards' && method === 'GET') {
      return new Response(
        JSON.stringify({
          boards: [
            { board_id: 'default', node_count: defaultNodes.length, edge_count: 0, updated_at: '2026-12-08T00:00:00Z' },
            { board_id: 'q1-launch', node_count: 1, edge_count: 0, updated_at: '2026-12-08T00:00:00Z' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/v1/canvas/boards/default' && method === 'GET') {
      return new Response(JSON.stringify({ board_id: 'default', nodes: defaultNodes, edges: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/v1/canvas/boards/topic%3Atop_swiss' && method === 'GET') {
      return new Response(
        JSON.stringify({ board_id: 'topic:top_swiss', nodes: [], edges: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/v1/canvas/boards/topic%3Atop_swiss:hydrate-topic' && method === 'POST') {
      if (failHydration) {
        failHydration = false
        return new Response('{}', { status: 500 })
      }
      return new Response(JSON.stringify(MOCK_HYDRATED_TOPIC_BOARD), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url.startsWith('/api/v1/canvas/boards/') && url.endsWith(':auto-layout') && method === 'POST') {
      defaultNodes = [
        { ...defaultNodes[0], x: 64, y: 64 },
        { ...defaultNodes[1], x: 640, y: 64 },
      ]
      return new Response(
        JSON.stringify({
          board_id: 'default',
          updated: defaultNodes.length,
          nodes: defaultNodes,
          edges: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/canvas/boards/') && url.endsWith(':export-markdown') && method === 'POST') {
      return new Response(
        JSON.stringify({
          board_id: 'default',
          title: '主空间画布',
          markdown: '# 主空间画布\n\n- 瑞士排印便签',
          node_count: defaultNodes.length,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/canvas/boards/') && url.endsWith(':export-project') && method === 'POST') {
      return new Response(
        JSON.stringify({
          project: MOCK_EXPORTED_PROJECT,
          linked_asset_count: 2,
          markdown: '# 主空间画布蓝图\n',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/canvas/boards/') && method === 'GET') {
      const boardId = decodeURIComponent(url.slice('/api/v1/canvas/boards/'.length))
      return new Response(JSON.stringify({ board_id: boardId, nodes: [], edges: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/v1/canvas/nodes' && method === 'POST') {
      noteCounter += 1
      const created = {
        id: `cn_dbl_${noteCounter}`,
        board_id: body.board_id ?? 'default',
        kind: body.kind ?? 'note',
        ref_id: body.ref_id ?? '',
        title: body.title ?? '随手便签',
        body_md: body.body_md ?? '',
        x: body.x ?? 0,
        y: body.y ?? 0,
        w: body.w ?? 248,
        h: body.h ?? 168,
        color: body.color ?? 'amber',
        collapsed: false,
        z_index: 5,
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      }
      if (created.board_id === 'default') defaultNodes = [...defaultNodes, created]
      return new Response(JSON.stringify(created), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url.startsWith('/api/v1/canvas/nodes/') && method === 'DELETE') {
      const deletedId = url.split('/').pop()
      defaultNodes = defaultNodes.filter((n) => n.id !== deletedId)
      return new Response(JSON.stringify({ deleted: deletedId }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/v1/canvas/nodes:batch-layout' && method === 'POST') {
      const items = (body?.items ?? []) as Array<{ id: string; x?: number; y?: number }>
      defaultNodes = defaultNodes.map((n) => {
        const hit = items.find((i) => i.id === n.id)
        return hit ? { ...n, x: hit.x ?? n.x, y: hit.y ?? n.y } : n
      })
      return new Response(JSON.stringify({ updated: items.length, nodes: defaultNodes }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/v1/research/settings') {
      return new Response(
        JSON.stringify({ auto: false, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 2, max_minutes: 5 }, choices: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/topics')) {
      return new Response(JSON.stringify({ items: MOCK_TOPICS }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/v1/projects/prj_canvas_1') {
      return new Response(JSON.stringify(MOCK_EXPORTED_PROJECT), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url.startsWith('/api/v1/projects')) {
      return new Response(JSON.stringify({ items: [MOCK_EXPORTED_PROJECT] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({ items: [], digests: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorTab: 'details',
    activeSessionId: null,
    daemonReadonly: false,
    authLocked: false,
    toasts: [],
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('Spatial Canvas M14 — Multi-Board, Hydration, Tidy Layout, Search & Export', () => {
  it('switches boards via CanvasBoardSelector, auto-hydrates topic board, and creates a standalone custom board', async () => {
    const calls: RecordedCall[] = []
    setupM14FetchMock(calls)

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-board-selector-btn')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-board-current-name')).toHaveTextContent('主空间画布')
      expect(screen.getByTestId('canvas-board-current-count')).toHaveTextContent('2')
    })

    // Zero native <select>
    expect(document.querySelectorAll('select').length).toBe(0)

    // Open board selector popover — verify solid opaque surface + topic & custom board entries
    fireEvent.click(screen.getByTestId('canvas-board-selector-btn'))
    const popover = screen.getByTestId('canvas-board-selector-popover')
    expect(popover.className).toContain('weft-popover')
    expect(popover.className).toContain('z-[82]')
    // The board counts and topic list load independently in the header.
    const topic = await screen.findByTestId('canvas-board-option-topic:top_swiss')
    expect(topic).toHaveTextContent('瑞士暖纸设计体系')
    expect(topic).toHaveTextContent('1 个模块')
    expect(await screen.findByTestId('canvas-board-option-q1-launch')).toBeInTheDocument()

    // Select unhydrated Topic board -> auto-hydrates via :hydrate-topic
    fireEvent.click(topic)
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url === '/api/v1/canvas/boards/topic%3Atop_swiss:hydrate-topic' &&
            (c.body as { topic_id: string }).topic_id === 'top_swiss',
        ),
      ).toBe(true)
      expect(screen.getByTestId('canvas-node-cn_top_frame')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-node-cn_top_mod')).toBeInTheDocument()
    })
    expect(screen.getByTestId('canvas-board-current-name')).toHaveTextContent('瑞士暖纸设计体系')

    // Create a standalone custom board inline
    fireEvent.click(screen.getByTestId('canvas-board-selector-btn'))
    fireEvent.change(screen.getByTestId('canvas-board-new-input'), {
      target: { value: 'Q2 发布企划' },
    })
    fireEvent.click(screen.getByTestId('canvas-board-new-submit'))

    await waitFor(() => {
      expect(screen.getByTestId('spatial-canvas')).toHaveAttribute('data-board-id', 'Q2-发布企划')
      expect(screen.getByTestId('canvas-board-current-name')).toHaveTextContent('Q2-发布企划')
    })
  })

  it('allows retry after topic hydration fails', async () => {
    const calls: RecordedCall[] = []
    setupM14FetchMock(calls, true)
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/tasks?board=topic:top_swiss']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('画布加载失败')).toBeInTheDocument()
    expect(screen.queryByTestId('canvas-empty-state')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByTestId('canvas-node-cn_top_frame')).toBeInTheDocument()
    expect(calls.filter((c) => c.url.endsWith(':hydrate-topic'))).toHaveLength(2)
  })

  it('auto-hydrates direct deep link /tasks?board=topic:top_swiss on first load', async () => {
    const calls: RecordedCall[] = []
    setupM14FetchMock(calls)

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks?board=topic:top_swiss']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('spatial-canvas')).toHaveAttribute('data-board-id', 'topic:top_swiss')
      expect(screen.getByTestId('canvas-node-cn_top_frame')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-node-cn_top_mod')).toBeInTheDocument()
    })
    expect(
      calls.some(
        (c) =>
          c.method === 'POST' &&
          c.url === '/api/v1/canvas/boards/topic%3Atop_swiss:hydrate-topic',
      ),
    ).toBe(true)
  })

  it('creates an instant sticky note on blank canvas double-click, focuses textarea, and undoes cleanly', async () => {
    const calls: RecordedCall[] = []
    setupM14FetchMock(calls)

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-cn_note_1')).toBeInTheDocument()
    })

    // Double-click inside existing note must NOT spawn a new note
    fireEvent.doubleClick(screen.getByTestId('canvas-node-cn_note_1'))
    expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/v1/canvas/nodes').length).toBe(0)

    // Double-click empty stage -> drops ready-to-edit sticky note at snapped world coords
    fireEvent.doubleClick(screen.getByTestId('spatial-canvas'), { clientX: 333, clientY: 221 })
    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-cn_dbl_1')).toBeInTheDocument()
      expect(document.activeElement).toBe(screen.getByTestId('canvas-note-textarea-cn_dbl_1'))
    })
    const createCall = calls.find((c) => c.method === 'POST' && c.url === '/api/v1/canvas/nodes')
    expect(createCall).toBeDefined()
    const payload = createCall?.body as { kind: string; x: number; y: number; color: string }
    expect(payload.kind).toBe('note')
    // #7 identity contract: new sticky notes carry a `design/swatches.ts` swatch id (never a
    // semantic --ok/--signal/--danger token), so the note keeps its color in every theme.
    expect(payload.color).toBe('ochre')
    expect(PAPER_SWATCHES.some((s) => s.id === payload.color)).toBe(true)
    expect(Math.abs(payload.x % 16)).toBe(0)
    expect(Math.abs(payload.y % 16)).toBe(0)

    // Undo deletes the created note
    fireEvent.click(screen.getByTestId('canvas-undo-btn'))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/canvas/nodes/cn_dbl_1')).toBe(true)
    })
  })

  it('runs Auto-Layout tidy, emits reversible undo via weft:register-undo, and restores prior positions on undo', async () => {
    const calls: RecordedCall[] = []
    setupM14FetchMock(calls)

    const undoEvents: WeftUndoEventDetail[] = []
    const onUndoEvent = (e: Event) => {
      undoEvents.push((e as CustomEvent<WeftUndoEventDetail>).detail)
    }
    window.addEventListener('weft:register-undo', onUndoEvent)

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-auto-layout-btn')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-node-cn_note_1')).toHaveStyle({ left: '420px', top: '160px' })
    })

    fireEvent.click(screen.getByTestId('canvas-auto-layout-btn'))

    await waitFor(() => {
      expect(
        calls.some(
          (c) => c.method === 'POST' && c.url === '/api/v1/canvas/boards/default:auto-layout',
        ),
      ).toBe(true)
      expect(screen.getByTestId('canvas-node-cn_note_1')).toHaveStyle({ left: '640px', top: '64px' })
    })

    expect(undoEvents.some((ev) => ev.label === '整理画布排版')).toBe(true)

    // Undo restores previous coordinates via :batch-layout
    fireEvent.click(screen.getByTestId('canvas-undo-btn'))
    await waitFor(() => {
      const batchCall = calls.find(
        (c) => c.method === 'POST' && c.url === '/api/v1/canvas/nodes:batch-layout',
      )
      expect(batchCall).toBeDefined()
      const items = (batchCall?.body as { items: Array<{ id: string; x: number; y: number }> }).items
      expect(items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'cn_frame_1', x: 48, y: 48 }),
          expect.objectContaining({ id: 'cn_note_1', x: 420, y: 160 }),
        ]),
      )
    })

    window.removeEventListener('weft:register-undo', onUndoEvent)
  })

  it('opens CanvasSearchOverlay via Cmd+F and toolbar lens, cycles matches with arrows/Enter, and highlights cards', async () => {
    const calls: RecordedCall[] = []
    setupM14FetchMock(calls)

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-cn_frame_1')).toBeInTheDocument()
    })

    // Trigger via Cmd+F
    fireEvent.keyDown(window, { key: 'f', metaKey: true })
    const overlay = screen.getByTestId('canvas-search-overlay')
    expect(overlay).toBeInTheDocument()
    expect(overlay.className).toContain('weft-popover')
    expect(overlay.className).toContain('z-[80]')

    const input = screen.getByTestId('canvas-search-input')
    fireEvent.change(input, { target: { value: '瑞士' } })
    expect(screen.getByTestId('canvas-search-count')).toHaveTextContent('1 / 2')
    expect(screen.getByTestId('canvas-node-cn_frame_1')).toHaveAttribute('data-search-match', 'true')

    // ArrowDown cycles to 2 / 2
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(screen.getByTestId('canvas-search-count')).toHaveTextContent('2 / 2')
    expect(screen.getByTestId('canvas-node-cn_note_1')).toHaveAttribute('data-search-match', 'true')

    // Escape closes overlay and clears highlight
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByTestId('canvas-search-overlay')).not.toBeInTheDocument()
    expect(screen.getByTestId('canvas-node-cn_note_1')).not.toHaveAttribute('data-search-match')

    // Toolbar lens icon re-opens overlay
    fireEvent.click(screen.getByTestId('canvas-search-btn'))
    expect(screen.getByTestId('canvas-search-overlay')).toBeInTheDocument()
  })

  it('exports Canvas to Markdown (clipboard) and creates a Build blueprint project navigating to /build?project=...', async () => {
    const calls: RecordedCall[] = []
    setupM14FetchMock(calls)

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-cn_note_1')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-export-btn')).not.toBeDisabled()
    })

    // 1. Copy Structured Markdown
    fireEvent.click(screen.getByTestId('canvas-export-btn'))
    const menu = screen.getByTestId('canvas-export-menu')
    expect(menu.className).toContain('weft-popover')
    expect(menu.className).toContain('z-[82]')
    expect(menu.className).toContain('top-full')
    expect(menu.className).toContain('mt-2')

    fireEvent.click(screen.getByTestId('canvas-export-markdown-btn'))
    await waitFor(() => {
      expect(
        calls.some(
          (c) => c.method === 'POST' && c.url === '/api/v1/canvas/boards/default:export-markdown',
        ),
      ).toBe(true)
      expect(writeText).toHaveBeenCalledWith('# 主空间画布\n\n- 瑞士排印便签')
    })

    // 2. Create Build Blueprint Project -> toast + navigate to /build?project=prj_canvas_1
    fireEvent.click(screen.getByTestId('canvas-export-btn'))
    fireEvent.click(screen.getByTestId('canvas-export-project-btn'))

    await waitFor(() => {
      expect(
        calls.some(
          (c) => c.method === 'POST' && c.url === '/api/v1/canvas/boards/default:export-project',
        ),
      ).toBe(true)
      expect(screen.getByTestId('build-page')).toBeInTheDocument()
    })
    expect(
      useUIStore.getState().toasts.some((t) => t.title.includes('2')),
    ).toBe(true)
  })
})
