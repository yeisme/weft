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
    id: 'top_1',
    slug: 'swiss-kit',
    name: '瑞士纸感界面体系',
    description: '从色彩、版面到导出产品包的完整模块协作',
    color: '#2563eb',
    status: 'active',
    tags: ['design', 'swiss'],
    sort_order: 1,
    open_task_count: 1,
    total_task_count: 2,
    modules: [
      {
        id: 'mod_design',
        topic_id: 'top_1',
        project_id: 'prj_01',
        name: '视觉与色彩令牌',
        summary: '四套主题色彩变量与圆角卡片层级',
        kind: 'design',
        status: 'done',
        sort_order: 1,
        asset_ids: ['ast_1'],
        tags: ['design'],
        created_at: '2026-12-08T00:00:00Z',
        updated_at: '2026-12-08T00:00:00Z',
      },
      {
        id: 'mod_code',
        topic_id: 'top_1',
        name: '组件库实现',
        summary: 'PageFrame 与毛玻璃浮层组件',
        kind: 'code',
        status: 'active',
        sort_order: 2,
        asset_ids: [],
        tags: ['code'],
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
    id: 'tsk_m1',
    title: '校对四套主题文字对比度',
    status: 'todo',
    priority: 'p1',
    topic_id: 'top_1',
    module_id: 'mod_design',
    assignee_kind: 'user',
    tags: ['design'],
    sort_order: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 'tsk_m2',
    title: '导出双语图标组件清单',
    status: 'done',
    priority: 'p2',
    topic_id: 'top_1',
    module_id: 'mod_code',
    assignee_kind: 'user',
    tags: ['code'],
    sort_order: 2,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

const MOCK_ASSETS = [
  {
    id: 'ast_1',
    blob_sha256: 'a'.repeat(64),
    title: '瑞士暖纸色板规范',
    stage: 'curated',
    rating: 5,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    tags: [{ ns: 'tag', value: 'design' }],
    blob: {
      sha256: 'a'.repeat(64),
      size: 2048,
      mime: 'text/markdown',
      media_kind: 'document',
      created_at: '2026-12-08T00:00:00Z',
    },
    revision: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    daemonReadonly: false,
    authLocked: false,
    toasts: [],
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('TopicsPage (/topics) & Cross-Entity TagPreviewDrawer', () => {
  it('renders Bento Topic cards, enters TopicModuleWorkspace, toggles inline module tasks, and quick-adds a task', async () => {
    const mutations: Array<{ method: string; url: string; body: unknown }> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/topics')) {
        return new Response(JSON.stringify({ items: MOCK_TOPICS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/tasks/') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}'))
        mutations.push({ method, url, body })
        return new Response(JSON.stringify({ ...MOCK_TASKS[0], ...body }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/tasks' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'))
        mutations.push({ method, url, body })
        return new Response(
          JSON.stringify({
            id: 'tsk_inline_new',
            sort_order: 3,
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
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(JSON.stringify({ items: MOCK_ASSETS, total: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/projects')) {
        return new Response(
          JSON.stringify({
            items: [{ id: 'prj_01', slug: 'swiss-kit', title: '瑞士界面蓝图', stage: 'building' }],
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
        <MemoryRouter initialEntries={['/topics']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('topics-page')).toBeInTheDocument()
      expect(screen.getByTestId('topic-card-top_1')).toBeInTheDocument()
    })

    expect(screen.getByTestId('top-query-bar')).toHaveTextContent('话题与模块')

    expect(screen.getByTestId('topics-page-body').className).toContain('pb-24')
    expect(screen.getByTestId('topic-card-top_1')).toHaveTextContent('1/2 模块已完成')

    // Click into TopicModuleWorkspace
    fireEvent.click(screen.getByTestId('topic-open-btn-top_1'))

    await waitFor(() => {
      expect(screen.getByTestId('topic-module-workspace')).toBeInTheDocument()
      expect(screen.getByTestId('module-card-mod_design')).toBeInTheDocument()
      expect(screen.getByTestId('module-card-mod_code')).toBeInTheDocument()
    })

    // Localized kind labels & linked project button
    expect(screen.getByTestId('module-card-mod_design')).toHaveTextContent('设计')
    expect(screen.getByTestId('module-card-mod_code')).toHaveTextContent('代码')
    expect(screen.getByTestId('module-open-project-mod_design')).toHaveTextContent('瑞士界面蓝图')

    // Toggle inline module task checkbox
    fireEvent.click(screen.getByTestId('module-task-toggle-tsk_m1'))
    await waitFor(() => {
      expect(
        mutations.some(
          (m) => m.method === 'PATCH' && m.url === '/api/v1/tasks/tsk_m1' && (m.body as { status: string }).status === 'done',
        ),
      ).toBe(true)
    })

    // Inline quick-add module task
    fireEvent.click(screen.getByTestId('module-add-task-btn-mod_code'))
    fireEvent.change(screen.getByTestId('module-quick-task-input-mod_code'), {
      target: { value: '补充深色主题回归验证' },
    })
    fireEvent.click(screen.getByTestId('module-quick-task-submit-mod_code'))

    await waitFor(() => {
      expect(
        mutations.some(
          (m) =>
            m.method === 'POST' &&
            m.url === '/api/v1/tasks' &&
            (m.body as { module_id: string; title: string }).module_id === 'mod_code' &&
            (m.body as { title: string }).title === '补充深色主题回归验证',
        ),
      ).toBe(true)
    })

    // Filter modules by kind
    fireEvent.click(screen.getByTestId('module-kind-filter-code'))
    expect(screen.queryByTestId('module-card-mod_design')).not.toBeInTheDocument()
    expect(screen.getByTestId('module-card-mod_code')).toBeInTheDocument()
  })

  it('surfaces Assets, Tasks, and Topics & Modules inside TagPreviewDrawer via /api/v1/tags/{key}/entities', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/tags/design/entities') {
        return new Response(
          JSON.stringify({
            tag: 'design',
            assets: MOCK_ASSETS,
            tasks: [MOCK_TASKS[0]],
            topics: [MOCK_TOPICS[0]],
            modules: [MOCK_TOPICS[0].modules[0]],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/tags')) {
        return new Response(
          JSON.stringify({
            untagged_count: 0,
            groups: [],
            items: [{ key: 'design', ns: 'tag', value: 'design', count: 3, pinned: true }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(JSON.stringify({ items: MOCK_ASSETS, total: 1 }), {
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
        <MemoryRouter initialEntries={['/tags']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('tag-gallery-card-design')).toBeInTheDocument()
    })

    const tagButtons = screen.getAllByText('#design')
    fireEvent.click(tagButtons[tagButtons.length - 1]!)
    await waitFor(() => {
      expect(screen.getByTestId('tag-preview-drawer')).toBeInTheDocument()
      expect(screen.getByTestId('tag-drawer-asset-ast_1')).toBeInTheDocument()
    })

    // Switch to Tasks tab
    fireEvent.click(screen.getByTestId('tag-drawer-tab-tasks'))
    await waitFor(() => {
      expect(screen.getByTestId('tag-drawer-task-tsk_m1')).toBeInTheDocument()
    })

    // Switch to Topics & Modules tab
    fireEvent.click(screen.getByTestId('tag-drawer-tab-topics'))
    await waitFor(() => {
      expect(screen.getByTestId('tag-drawer-topic-top_1')).toBeInTheDocument()
      expect(screen.getByTestId('tag-drawer-module-mod_design')).toBeInTheDocument()
    })
  })

  it('deep-links /topics?module=mod_code directly into parent Topic workspace and highlights the module', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/topics')) {
        return new Response(JSON.stringify({ items: MOCK_TOPICS }), {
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
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/topics?module=mod_code']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('topic-module-workspace')).toBeInTheDocument()
      expect(screen.getByTestId('module-card-mod_code').className).toContain('ring-2')
    })
  })
})
