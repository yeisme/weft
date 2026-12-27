import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ResearchWatchPanel } from './ResearchWatchPanel'

/** What the daemon says when a test has nothing to say about it. The Agent sheet asks for its research limits on every page. */
const usual = (url: string) =>
  url === '/api/v1/research/settings'
    ? { auto: false, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 2, max_minutes: 5 }, choices: [] }
    : { items: [], digests: [] }

const MOCK_TOPICS = [
  {
    id: 'top_1',
    slug: 'swiss-kit',
    name: '瑞士纸感界面体系',
    description: '从色彩、版面到导出产品包的完整模块协作',
    color: '#5e6fb5',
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

const MOCK_TOPIC_WATCHES = [
  {
    id: 'wch_top_1',
    target_kind: 'topic',
    target_id: 'top_1',
    name: '瑞士纸感研究',
    urls: [],
    keywords: [],
    prompt: '',
    schedule: 'daily',
    enabled: true,
    last_status: 'running',
    unread_count: 0,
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
      if (url.startsWith('/api/v1/research/watches')) {
        return new Response(JSON.stringify({ items: MOCK_TOPIC_WATCHES }), {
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
      return new Response(JSON.stringify(usual(url)), {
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

    // #35 Moodboard collage cover: role=img wrapper, 2x2 grid, module thumbnails
    const moodboard = screen.getByTestId('topic-moodboard-top_1')
    expect(moodboard).toHaveAttribute('role', 'img')
    expect(moodboard).toHaveAttribute('aria-label', '瑞士纸感界面体系 情绪板')
    expect(moodboard.className).toContain('grid-cols-2')
    expect(moodboard.querySelectorAll('img')).toHaveLength(1)
    expect(moodboard.querySelectorAll('div').length).toBeGreaterThanOrEqual(4)

    // #35 Research watch status dot reflects last_status=running
    const watchDot = await screen.findByTestId('topic-research-dot-top_1')
    expect(watchDot).toHaveAttribute('data-status', 'running')
    expect(watchDot).toHaveAttribute('aria-label', '研究监控运行中')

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
      return new Response(JSON.stringify(usual(url)), {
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

    // Right-click TagGalleryCard opens native macOS ContextMenu
    fireEvent.contextMenu(screen.getByTestId('tag-gallery-card-design'), { clientX: 220, clientY: 160 })
    expect(screen.getByTestId('tag-context-menu-design')).toBeInTheDocument()
    expect(screen.getByTestId('context-menu-item-filter')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('tag-context-menu-design')).toBeNull()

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
      return new Response(JSON.stringify(usual(url)), {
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

  it('runs Scheduled Research Watches with 1-click Research Now, renders diff digest, marks read, sends to canvas, and opens ContextMenu on Topics & Tags', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = []
    const MOCK_WATCH = {
      id: 'rw_1',
      target_kind: 'topic',
      target_id: 'top_1',
      name: '瑞士排版趋势监测',
      urls: ['https://example.org/swiss-grid'],
      keywords: ['typography', 'grid'],
      prompt: '总结最新排版动态',
      schedule: 'daily',
      agent_id: 'weft-byok',
      enabled: true,
      last_status: 'idle',
      unread_count: 0,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    }
    const MOCK_DIGEST = {
      id: 'rd_1',
      watch_id: 'rw_1',
      target_kind: 'topic',
      target_id: 'top_1',
      title: '瑞士排版动态简报 #1',
      summary_md: '### 核心要点\n新增对暖纸网格留白比例的实证研究。',
      diff_highlights: ['新增 14px 圆角悬浮卡片基准案例'],
      sources: [{ url: 'https://example.org/swiss-grid', title: 'Swiss Grid Notes', excerpt: '...' }],
      attached_asset_ids: ['ast_1'],
      provider_mode: 'offline_digest',
      duration_ms: 42,
      read_at: '',
      created_at: '2026-12-08T10:00:00Z',
    }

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
      if (url.startsWith('/api/v1/topics')) {
        return new Response(JSON.stringify({ items: MOCK_TOPICS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/research/watches/rw_1:run') && method === 'POST') {
        return new Response(
          JSON.stringify({
            watch: { ...MOCK_WATCH, last_status: 'succeeded', unread_count: 1 },
            digest: MOCK_DIGEST,
            attached_assets: MOCK_ASSETS,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/research/watches')) {
        return new Response(JSON.stringify({ watches: [MOCK_WATCH], items: [MOCK_WATCH] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/research/digests/rd_1:mark-read' && method === 'POST') {
        return new Response(
          JSON.stringify({ digest: { ...MOCK_DIGEST, read_at: '2026-12-08T10:05:00Z' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/research/digests')) {
        return new Response(JSON.stringify({ digests: [], items: [], unread_total: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/canvas/nodes' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'cn_dig_1',
            board_id: 'default',
            kind: 'digest',
            ref_id: 'rd_1',
            title: MOCK_DIGEST.title,
            x: 160,
            y: 140,
            w: 284,
            h: 176,
            z_index: 5,
            created_at: '2026-12-08T10:06:00Z',
            updated_at: '2026-12-08T10:06:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(JSON.stringify({ items: MOCK_ASSETS, total: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify(usual(url)), {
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

    // Right-click Topic card opens native macOS ContextMenu
    await waitFor(() => {
      expect(screen.getByTestId('topic-card-top_1')).toBeInTheDocument()
    })
    fireEvent.contextMenu(screen.getByTestId('topic-card-top_1'), { clientX: 200, clientY: 160 })
    expect(screen.getByTestId('topic-context-menu')).toBeInTheDocument()
    expect(screen.getByTestId('context-menu-item-topic-watch')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('context-menu-item-open-topic'))

    // Inside TopicModuleWorkspace, ResearchWatchPanel loads & runs 1-click "立即调研"
    await waitFor(() => {
      expect(screen.getByTestId('research-watch-panel')).toBeInTheDocument()
      expect(screen.getByTestId('research-watch-card-rw_1')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('research-run-watch-rw_1'))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url === '/api/v1/research/watches/rw_1:run' &&
            (c.body as { force: boolean }).force === true,
        ),
      ).toBe(true)
      expect(screen.getByTestId('research-digest-rd_1')).toBeInTheDocument()
    })

    expect(screen.getByTestId('research-digest-rd_1')).toHaveTextContent('新增 14px 圆角悬浮卡片基准案例')
    expect(screen.getByTestId('digest-attached-asset-ast_1')).toHaveTextContent('瑞士暖纸色板规范')

    // Mark Read & Send to Spatial Canvas
    fireEvent.click(screen.getByTestId('digest-mark-read-rd_1'))
    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/v1/research/digests/rd_1:mark-read')).toBe(true)
    })

    fireEvent.click(screen.getByTestId('digest-send-canvas-rd_1'))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url === '/api/v1/canvas/nodes' &&
            (c.body as { kind: string; ref_id: string }).kind === 'digest' &&
            (c.body as { kind: string; ref_id: string }).ref_id === 'rd_1',
        ),
      ).toBe(true)
    })

    // Open New Watch modal and confirm zero native <select>
    fireEvent.click(screen.getByTestId('research-new-watch-btn'))
    expect(screen.getByTestId('research-watch-modal')).toBeInTheDocument()
    expect(document.querySelectorAll('select').length).toBe(0)
  })

  it('opens a Topic directly in its dedicated Spatial Canvas board from TopicBentoCard context menu and TopicModuleWorkspace button', async () => {
    const calls: Array<{ method: string; url: string }> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      calls.push({ method, url })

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
      if (url === '/api/v1/canvas/boards') {
        return new Response(JSON.stringify({ boards: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/canvas/boards/topic%3Atop_1' && method === 'GET') {
        return new Response(JSON.stringify({ board_id: 'topic:top_1', nodes: [], edges: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/canvas/boards/topic%3Atop_1:hydrate-topic' && method === 'POST') {
        return new Response(
          JSON.stringify({
            board_id: 'topic:top_1',
            created_count: 1,
            nodes: [
              {
                id: 'cn_hydrated_top_1',
                board_id: 'topic:top_1',
                kind: 'topic',
                ref_id: 'top_1',
                title: '瑞士纸感界面体系',
                x: 80,
                y: 80,
                w: 280,
                h: 160,
                z_index: 1,
                created_at: '2026-12-08T00:00:00Z',
                updated_at: '2026-12-08T00:00:00Z',
              },
            ],
            edges: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify(usual(url)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    // 1. From TopicBentoCard context menu ("在空间画布中打开") -> /tasks?board=topic:top_1
    const qc1 = createStudioQueryClient()
    const first = render(
      <QueryClientProvider client={qc1}>
        <MemoryRouter initialEntries={['/topics']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('topic-card-top_1')).toBeInTheDocument()
    })

    fireEvent.contextMenu(screen.getByTestId('topic-card-top_1'), { clientX: 210, clientY: 160 })
    const ctxCanvasBtn = screen.getByTestId('context-menu-item-open-topic-canvas')
    expect(ctxCanvasBtn).toHaveTextContent('在空间画布中打开')
    fireEvent.click(ctxCanvasBtn)

    await waitFor(() => {
      expect(screen.getByTestId('spatial-canvas')).toHaveAttribute('data-board-id', 'topic:top_1')
      expect(screen.getByTestId('canvas-node-cn_hydrated_top_1')).toBeInTheDocument()
    })
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.url === '/api/v1/canvas/boards/topic%3Atop_1:hydrate-topic',
      ),
    ).toBe(true)
    first.unmount()

    // 2. From TopicModuleWorkspace header action button ("在空间画布中打开") -> /tasks?board=topic:top_1
    const qc2 = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={['/topics?topic=top_1']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('topic-module-workspace')).toBeInTheDocument()
      expect(screen.getByTestId('topic-open-canvas-btn')).toHaveTextContent('在空间画布中打开')
    })

    fireEvent.click(screen.getByTestId('topic-open-canvas-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('spatial-canvas')).toHaveAttribute('data-board-id', 'topic:top_1')
    })
  })
})

describe('ResearchWatchPanel recovery states', () => {
  it('distinguishes unavailable watches and digests from empty results and retries each query', async () => {
    const requests: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      requests.push(url)
      if (url.includes('/research/watches')) {
        return new Response(JSON.stringify({ error: 'watches unavailable' }), { status: 503 })
      }
      if (url.includes('/research/digests')) {
        return new Response(JSON.stringify({ error: 'digests unavailable' }), { status: 503 })
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 })
    })
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ResearchWatchPanel
            targetKind="topic"
            targetId="top_1"
            defaultName="Swiss editorial watch"
            assetsById={new Map()}
            readOnly={false}
            onOpenAsset={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('research-watches-error')).toBeInTheDocument()
      expect(screen.getByTestId('research-digests-error')).toBeInTheDocument()
    })

    const retryButtons = screen.getAllByText('重试')
    expect(retryButtons).toHaveLength(2)
    fireEvent.click(retryButtons[0])
    fireEvent.click(retryButtons[1])
    expect(requests.filter((url) => url.includes('/research/')).length).toBeGreaterThanOrEqual(2)
  })
})

describe('a research run that brings nothing back', () => {
  const watch = {
    id: 'rw_wiki', target_kind: 'topic', target_id: 'top_1', name: '栅格监测', urls: ['https://zh.wiki.test/wiki/%E6%A0%85%E6%A0%BC'], keywords: [], prompt: '',
    schedule: 'daily', agent_id: '', enabled: true, last_status: 'succeeded', last_error: '', unread_count: 0,
    created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z',
  }
  const why = '监测的页面一个都没读到：这个网页要登录后才能看到内容'

  function show(now: typeof watch) {
    let current = now
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes(':run')) {
        current = { ...current, last_status: 'failed', last_error: why }
        return new Response(JSON.stringify({ error: { code: 'VALIDATION_FAILED', message: why } }), { status: 422 })
      }
      return new Response(JSON.stringify(url.includes('/research/watches') ? { watches: [current] } : { digests: [], unread_total: 0 }), { status: 200 })
    })
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter>
          <ResearchWatchPanel targetKind="topic" targetId="top_1" defaultName="x" assetsById={new Map()} readOnly={false} onOpenAsset={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('says why at once and on the watch itself, which no longer looks fine', async () => {
    show(watch)
    const card = await screen.findByTestId('research-watch-card-rw_wiki')
    expect(card).toHaveTextContent('已更新')
    expect(card).toHaveTextContent('zh.wiki.test/wiki/栅格')
    expect(screen.queryByTestId('research-why-rw_wiki')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('research-run-watch-rw_wiki'))
    expect(await screen.findByTestId('research-why-rw_wiki')).toHaveTextContent(why)
    expect(screen.getByTestId('research-watch-card-rw_wiki')).toHaveTextContent('执行失败')
    expect(useUIStore.getState().toasts.at(-1)).toMatchObject({ tone: 'error', title: '这次调研没有结果', description: why })
  })

  it('says in words that the last run was cut off', async () => {
    show({ ...watch, last_status: 'failed', last_error: 'interrupted' })
    expect(await screen.findByTestId('research-why-rw_wiki')).toHaveTextContent('上次还没跑完，Weft 就退出了')
  })
})

describe('Topic card bento interactions (M21 §3B)', () => {
  it('routes into the topic workspace when the card body is clicked and shows a labelled paused research status', async () => {
    const pausedWatch = {
      id: 'wch_paused',
      target_kind: 'topic',
      target_id: 'top_1',
      name: '暂停的监控',
      urls: [],
      keywords: [],
      prompt: '',
      schedule: 'daily',
      enabled: false,
      last_status: 'idle',
      unread_count: 3,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T00:00:00Z',
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/research/watches')) {
        return new Response(JSON.stringify({ items: [pausedWatch] }), {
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
      return new Response(JSON.stringify(usual(url)), {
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

    await waitFor(() => expect(screen.getByTestId('topic-card-top_1')).toBeInTheDocument())
    const status = await screen.findByTestId('topic-research-dot-top_1')
    // Never colour alone: the dot always carries a visible text label and an accessible name.
    expect(status).toHaveAttribute('data-status', 'paused')
    expect(status).toHaveAccessibleName('研究监控已暂停')
    expect(status).toHaveTextContent('研究监控已暂停')

    // Click the card body (a non-button region) to enter the existing topic destination.
    fireEvent.click(screen.getByText('从色彩、版面到导出产品包的完整模块协作'))
    await waitFor(() => expect(screen.getByTestId('topic-module-workspace')).toBeInTheDocument())
  })
})
