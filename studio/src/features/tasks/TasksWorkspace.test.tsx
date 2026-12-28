import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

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

const MOCK_TASKS = [
  {
    id: 'tsk_1',
    title: '完成双语展示页验收',
    description_md: '核对中英切换与移动端排版',
    status: 'todo',
    priority: 'p0',
    due_at: '2026-12-08T23:59:59Z',
    topic_id: 'top_swiss',
    module_id: 'mod_grid',
    project_id: 'prj_01',
    source_md_line: 14,
    tags: ['design', 'release'],
    assignee_kind: 'user',
    sort_order: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 'tsk_2',
    title: '整理高分素材双语摘要',
    description_md: '让 Agent 批量提炼要点',
    status: 'in_progress',
    priority: 'p1',
    topic_id: 'top_swiss',
    tags: ['ai'],
    assignee_kind: 'agent',
    assignee_agent_id: 'weft-byok',
    sort_order: 2,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 'tsk_3',
    title: '归档历史草图',
    status: 'done',
    priority: 'p3',
    assignee_kind: 'user',
    sort_order: 3,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

const MOCK_BOARD = {
  board_id: 'default',
  nodes: [
    {
      id: 'cn_frame_1',
      board_id: 'default',
      kind: 'frame',
      ref_id: 'top_swiss',
      title: '瑞士暖纸分组框',
      body_md: '',
      x: 40,
      y: 40,
      w: 620,
      h: 360,
      color: 'blue',
      collapsed: false,
      z_index: 1,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    },
    {
      id: 'cn_task_2',
      board_id: 'default',
      kind: 'task',
      ref_id: 'tsk_2',
      title: '整理高分素材双语摘要',
      body_md: '',
      x: 80,
      y: 110,
      w: 268,
      h: 150,
      color: '',
      collapsed: false,
      z_index: 2,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    },
    {
      id: 'cn_note_1',
      board_id: 'default',
      kind: 'note',
      ref_id: '',
      title: '构思便签',
      body_md: '优先梳理双语标题',
      x: 390,
      y: 110,
      w: 240,
      h: 150,
      color: 'amber',
      collapsed: false,
      z_index: 3,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    },
    {
      id: 'cn_digest_1',
      board_id: 'default',
      kind: 'digest',
      ref_id: 'dig_1',
      title: '瑞士排版周报',
      body_md: '新增网格排版案例',
      x: 390,
      y: 290,
      w: 260,
      h: 140,
      color: 'sage',
      collapsed: false,
      z_index: 4,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    },
  ],
  edges: [
    {
      id: 'ce_1',
      board_id: 'default',
      source_node_id: 'cn_task_2',
      target_node_id: 'cn_note_1',
      label: '产出',
      style: 'solid',
      color: '',
      created_at: '2026-12-08T00:00:00Z',
    },
  ],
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
    activeSessionId: null, stagedDispatch: null, dispatchingTaskId: null,
    daemonReadonly: false,
    authLocked: false,
    toasts: [],
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  // Canvas viewport memory (#6) is per board in localStorage; keep tests independent.
  window.localStorage.clear()
})

describe('TasksPage (/tasks) — Infinite Spatial Canvas & Compact Checklist', () => {
  it('renders Spatial Canvas by default with nodes, edges, minimap, toolbar, context menu, Agent dispatch, and 1-click Compact Checklist', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (method !== 'GET') calls.push({ method, url, body })

      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/canvas/boards/default') {
        return new Response(JSON.stringify(MOCK_BOARD), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/canvas/nodes' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'cn_created_1',
            board_id: 'default',
            kind: body.kind ?? 'note',
            ref_id: body.ref_id ?? '',
            title: body.title ?? '随手便签',
            body_md: body.body_md ?? '',
            x: body.x ?? 100,
            y: body.y ?? 100,
            w: body.w ?? 248,
            h: body.h ?? 168,
            color: body.color ?? '',
            collapsed: false,
            z_index: 5,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/canvas/nodes/') && method === 'PATCH') {
        return new Response(JSON.stringify({ ...MOCK_BOARD.nodes[2], ...body }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/canvas/edges/') && method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: 'ce_1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/tasks/tsk_2:run-agent' && method === 'POST') {
        return new Response(
          JSON.stringify({
            task: { ...MOCK_TASKS[1], status: 'review' },
            session: { id: 'ses_agent_task_2', status: 'running', agent_id: 'ag_byok' },
            async: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/tasks' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'tsk_new_1',
            sort_order: 4,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
            ...body,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/tasks')) {
        return new Response(JSON.stringify({ items: MOCK_TASKS }), {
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
      if (url.startsWith('/api/v1/acp/agents')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ag_byok',
                slug: 'weft-byok',
                name: 'Weft 内置模型',
                kind: 'byok',
                command: '',
                sandbox_mode: 'read_only',
                max_concurrency: 2,
                timeout_sec: 60,
                enabled: true,
                builtin: true,
                status: 'idle',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [], digests: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // The lazy route and identity lookup run before the canvas query starts.
    await screen.findByTestId('spatial-canvas', {}, { timeout: 4000 })
    await waitFor(() => {
      expect(screen.getByTestId('canvas-node-cn_frame_1')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-node-cn_task_2')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-node-cn_note_1')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-node-cn_digest_1')).toBeInTheDocument()
      expect(screen.getByTestId('canvas-edge-ce_1')).toBeInTheDocument()
    })

    // Zero native <select>, minimap & toolbar visible, and one menu with every view
    expect(document.querySelectorAll('select').length).toBe(0)
    expect(screen.getByTestId('canvas-minimap')).toBeInTheDocument()
    expect(within(screen.getByTestId('tasks-page-toolbar')).getByTestId('canvas-toolbar')).toBeInTheDocument()
    expect(screen.getByTestId('tasks-view-btn')).toHaveAccessibleName('视图 · 画布')
    const show = (view: string) => {
      fireEvent.click(screen.getByTestId('tasks-view-btn'))
      fireEvent.click(within(screen.getByTestId('tasks-view-menu')).getByText(view))
    }

    // Inline sticky note save on blur (click view mode to enter inline edit mode)
    fireEvent.click(screen.getByTestId('canvas-note-view-cn_note_1'))
    const noteArea = screen.getByTestId('canvas-note-textarea-cn_note_1')
    fireEvent.change(noteArea, { target: { value: '更新后的空间便签结论' } })
    fireEvent.blur(noteArea)
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'PATCH' &&
            c.url === '/api/v1/canvas/nodes/cn_note_1' &&
            (c.body as { body_md: string }).body_md === '更新后的空间便签结论',
        ),
      ).toBe(true)
    })

    // Canvas dispatch only stages. Enter sends the edited instruction.
    fireEvent.click(screen.getByTestId('canvas-node-run-agent-cn_task_2'))
    const dispatch = await screen.findByTestId('dispatch-prompt')
    await waitFor(() => expect(dispatch).toHaveFocus())
    expect(calls.filter((c) => c.url.endsWith(':run-agent'))).toHaveLength(0)
    fireEvent.change(dispatch, { target: { value: '请先概括素材，再列出建议。' } })
    fireEvent.keyDown(dispatch, { key: 'Enter' })
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith(':run-agent'))).toEqual([{
      method: 'POST', url: '/api/v1/tasks/tsk_2:run-agent', body: {
        agent_id: 'ag_byok', locale: 'zh-CN', async: true, asset_ids: [], prompt_override: '请先概括素材，再列出建议。',
      },
    }]))
    expect(useUIStore.getState().activeSessionId).toBe('ses_agent_task_2')
    await waitFor(() => expect(screen.getByTestId('agent-layer')).toHaveAttribute('data-view', 'thread'))

    // Right-click blank canvas -> ContextMenu -> create Sticky Note
    fireEvent.contextMenu(screen.getByTestId('spatial-canvas'), { clientX: 300, clientY: 220 })
    expect(screen.getByTestId('canvas-context-menu')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('context-menu-item-new-note'))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v1/canvas/nodes')).toBe(true)
    })

    // Click edge SELECTS the connector (#34); no DELETE request fires until Delete is pressed
    const edgeHit = screen.getByTestId('canvas-edge-ce_1')
    fireEvent.click(edgeHit)
    expect(edgeHit).toHaveAttribute('data-selected', 'true')
    expect(screen.getByTestId('canvas-edge-selected-ce_1')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/canvas/edges/ce_1')).toBe(false)
    // Delete key removes it (undoable) — M18 contract
    fireEvent.keyDown(window, { key: 'Delete' })
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/canvas/edges/ce_1')).toBe(true)
    })

    // The timeline has no board to choose; the list hands a task to an agent, writes one and is narrowed by the side bar
    show('时间线')
    expect(screen.getByTestId('tasks-timeline-view')).toBeInTheDocument()
    expect(screen.queryByTestId('canvas-board-selector-btn')).not.toBeInTheDocument()
    show('清单')
    const list = within(screen.getByTestId('tasks-compact-checklist'))
    expect(list.getByTestId('task-tsk_1')).toBeInTheDocument()
    expect(list.getByTestId('task-tsk_3')).toBeInTheDocument()
    expect(screen.getByTestId('tasks-page-body').className).toContain('pb-24')
    fireEvent.click(screen.getByTestId('task-run-tsk_1'))
    const checklistDraft = await screen.findByTestId('dispatch-prompt')
    expect(checklistDraft).toHaveValue('请完成「完成双语展示页验收」。')
    fireEvent.keyDown(checklistDraft, { key: 'Escape' })
    expect(calls.filter((c) => c.url.endsWith(':run-agent'))).toHaveLength(1)

    fireEvent.change(screen.getByTestId('task-writer'), { target: { value: '检查四套主题网格点阵' } })
    fireEvent.submit(screen.getByTestId('task-writer').closest('form')!)
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url === '/api/v1/tasks' &&
            (c.body as { title: string }).title === '检查四套主题网格点阵',
        ),
      ).toBe(true)
    })

    const rail = within(screen.getByTestId('left-rail'))
    fireEvent.click(rail.getByTestId('tasks-rail-list-done'))
    expect(screen.getByTestId('tasks-rail-list-done')).toHaveAttribute('aria-current', 'page')
    expect(within(screen.getByTestId('tasks-page')).getByTestId('task-tsk_3')).toBeInTheDocument()
    expect(within(screen.getByTestId('tasks-page')).queryByTestId('task-tsk_1')).not.toBeInTheDocument()
    fireEvent.click(rail.getByTestId('tasks-rail-topic-top_swiss'))
    expect(within(screen.getByTestId('tasks-page')).getByTestId('task-tsk_1')).toBeInTheDocument()
    expect(within(screen.getByTestId('tasks-page')).queryByTestId('task-tsk_3')).not.toBeInTheDocument()
  })

  it('shows a task from its address in the side panel, with its blueprint and @ names, and Run with Agent only asks first', async () => {
    const sent: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if ((init?.method || 'GET') !== 'GET') sent.push(url)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/canvas/boards/default') {
        return new Response(JSON.stringify(MOCK_BOARD), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/tasks')) {
        return new Response(JSON.stringify({ items: MOCK_TASKS }), {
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
      return new Response(JSON.stringify({ items: [], digests: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tasks?task=tsk_1']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(within(screen.getByTestId('task-detail-panel')).getByTestId('task-detail-form')).toBeInTheDocument()
      expect(screen.getByTestId('task-title-input')).toHaveValue('完成双语展示页验收')
      expect(screen.getByTestId('task-open-project-btn')).toBeInTheDocument()
    })

    const descInput = screen.getByTestId('task-desc-input') as HTMLTextAreaElement
    fireEvent.change(descInput, { target: { value: '/h1' } })
    expect(screen.queryByTestId('markdown-mention-popover')).toBeNull()

    fireEvent.change(descInput, { target: { value: '关联 @瑞士' } })
    await waitFor(() => {
      expect(screen.getByTestId('markdown-mention-popover')).toHaveAttribute('data-mode', 'mention')
      expect(screen.getByTestId('mention-option-topic-top_swiss')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('mention-option-topic-top_swiss'))
    expect(descInput.value).toContain('@[瑞士暖纸设计体系](weft://topic/top_swiss)')
    // The caret goes behind the name a frame later. Nobody presses the next button before that.
    await waitFor(() => expect(descInput).toHaveFocus())
    fireEvent.click(screen.getByTestId('task-modal-run-agent-btn'))
    const bar = await screen.findByTestId('dispatch-confirm-bar')
    expect(bar).toHaveTextContent('完成双语展示页验收')
    expect(bar).toHaveTextContent('瑞士暖纸设计体系')
    expect(bar).toHaveTextContent('栅格与令牌规范')
    await waitFor(() => expect(within(bar).getByTestId('dispatch-prompt')).toHaveFocus())
    // Nothing has run yet, and the task stays where it was.
    expect(sent.filter((url) => url.endsWith(':run-agent'))).toHaveLength(0)
    expect(screen.getByTestId('task-detail-panel')).toBeInTheDocument()
  })
})
