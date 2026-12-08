import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

function createMockDataTransfer() {
  const store = new Map<string, string>()
  return {
    effectAllowed: 'move',
    dropEffect: 'move',
    get types() {
      return Array.from(store.keys())
    },
    setData(type: string, value: string) {
      store.set(type, value)
    },
    getData(type: string) {
      return store.get(type) ?? ''
    },
  }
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
})

describe('TasksPage (/tasks) — Kanban, List, Today Focus, Drag-Drop & Agent Dispatch', () => {
  it('renders localized 4-column Kanban with zero raw enums, supports drag-drop, view switching, task creation, and 1-click Agent dispatch', async () => {
    const patchCalls: Array<{ url: string; body: unknown }> = []
    const postCalls: Array<{ url: string; body: unknown }> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/tasks/tsk_2:run-agent' && method === 'POST') {
        postCalls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) })
        return new Response(
          JSON.stringify({
            task: { ...MOCK_TASKS[1], status: 'review' },
            session_id: 'ses_agent_task_2',
            message_markdown: '已完成双语摘要整理。',
            provider_mode: 'offline_fallback',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/tasks/') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}'))
        patchCalls.push({ url, body })
        return new Response(JSON.stringify({ ...MOCK_TASKS[0], ...body }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/tasks' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'))
        postCalls.push({ url, body })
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
      return new Response(JSON.stringify({ items: [] }), {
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

    await waitFor(() => {
      expect(screen.getByTestId('tasks-page')).toBeInTheDocument()
      expect(screen.getByTestId('task-card-tsk_1')).toBeInTheDocument()
      expect(screen.getByTestId('task-card-tsk_2')).toBeInTheDocument()
      expect(screen.getByTestId('task-card-tsk_3')).toBeInTheDocument()
    })

    // LeftRail shows 任务中心 (2 open tasks) & 话题与模块 (1 active topic), and TopQueryBar shows 任务中心
    const leftRail = screen.getByTestId('left-rail')
    expect(leftRail).toHaveTextContent('任务中心')
    expect(leftRail).toHaveTextContent('话题与模块')
    const topBar = screen.getByTestId('top-query-bar')
    expect(topBar).toHaveTextContent('任务中心')
    expect(topBar.className).toContain('z-20')

    // PageFrame clearance & zero native HTML select controls
    expect(screen.getByTestId('tasks-page-body').className).toContain('pb-24')
    expect(document.querySelectorAll('select').length).toBe(0)

    // Localized priority & status labels, zero raw snake_case enum leaks
    const boardText = screen.getByTestId('tasks-kanban-board').textContent ?? ''
    expect(boardText).toContain('待办')
    expect(boardText).toContain('进行中')
    expect(boardText).toContain('待审阅')
    expect(boardText).toContain('已完成')
    expect(boardText).toContain('紧急 P0')
    expect(boardText).toContain('高 P1')
    expect(boardText).not.toContain('in_progress')

    // Drag task 1 from todo column into review column
    const card1 = screen.getByTestId('task-card-tsk_1')
    const reviewCol = screen.getByTestId('kanban-col-review')
    const dt = createMockDataTransfer()
    fireEvent.dragStart(card1, { dataTransfer: dt })
    fireEvent.dragOver(reviewCol, { dataTransfer: dt })
    fireEvent.drop(reviewCol, { dataTransfer: dt })

    await waitFor(() => {
      expect(patchCalls.some((c) => c.url === '/api/v1/tasks/tsk_1' && (c.body as { status: string }).status === 'review')).toBe(true)
    })

    // 1-Click Agent Dispatch on Agent-assigned task
    fireEvent.click(screen.getByTestId('task-run-agent-tsk_2'))
    await waitFor(() => {
      expect(postCalls.some((c) => c.url === '/api/v1/tasks/tsk_2:run-agent')).toBe(true)
    })
    expect(useUIStore.getState().activeSessionId).toBe('ses_agent_task_2')
    expect(useUIStore.getState().inspectorTab).toBe('ai')

    // Switch to List & Today Focus views
    fireEvent.click(screen.getByTestId('tasks-view-list'))
    expect(screen.getByTestId('tasks-flat-list')).toBeInTheDocument()
    expect(screen.getByTestId('task-row-tsk_1')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('tasks-view-today'))
    expect(screen.getByTestId('tasks-today-list')).toBeInTheDocument()
    expect(screen.getByTestId('task-row-tsk_1')).toBeInTheDocument()
    expect(screen.queryByTestId('task-row-tsk_3')).not.toBeInTheDocument()

    // Open New Task modal & submit
    fireEvent.click(screen.getByTestId('tasks-new-btn'))
    expect(screen.getByTestId('task-detail-form')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('task-title-input'), { target: { value: '补充发布截图' } })
    fireEvent.click(screen.getByTestId('task-save-btn'))

    await waitFor(() => {
      expect(postCalls.some((c) => c.url === '/api/v1/tasks' && (c.body as { title: string }).title === '补充发布截图')).toBe(true)
    })
  })

  it('opens TaskDetailModal via /tasks?task=<id> deep link with blueprint jump button', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/tasks')) {
        return new Response(JSON.stringify({ items: MOCK_TASKS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/topics')) {
        return new Response(JSON.stringify({ items: MOCK_TOPICS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [] }), {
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
      expect(screen.getByTestId('task-detail-form')).toBeInTheDocument()
      expect(screen.getByTestId('task-title-input')).toHaveValue('完成双语展示页验收')
      expect(screen.getByTestId('task-open-project-btn')).toBeInTheDocument()
    })

    // @ mentions work inside TaskDetailModal description textarea while / slash stays disabled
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
  })
})
