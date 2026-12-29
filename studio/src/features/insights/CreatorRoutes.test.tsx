import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    inspectorOpen: false,
    daemonReadonly: false,
    authLocked: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function mockApiFetch(requestedUrls?: string[], options: { failTasks?: boolean; singleDay?: boolean } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    requestedUrls?.push(url)
    if (options.failTasks && url.startsWith('/api/v1/tasks')) {
      return new Response(JSON.stringify({ error: 'tasks unavailable' }), { status: 503 })
    }
    // The Agent sheet lies over every page and asks for these.
    if (url.startsWith('/api/v1/research/settings')) {
      return Response.json({ auto: true, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 2, max_minutes: 5 }, choices: [] })
    }
    if (url.startsWith('/api/v1/auth/status')) {
      return new Response(
        JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/insights')) {
      return new Response(
        JSON.stringify({
          generated_at: '2026-12-07T09:00:00Z',
          index_stats: { indexed_assets: 120, last_query_ms: 0.12, cache_hit: true },
          studio_pulse: {
            tasks_total: 12,
            tasks_done: 7,
            tasks_in_progress: 3,
            canvas_boards: 2,
            canvas_nodes: 18,
            canvas_edges: 9,
            research_watches_active: 4,
            research_digests_total: 11,
            research_unread: options.singleDay ? 1 : 3,
            remote_acp_nodes: 3,
            remote_acp_online: 2,
            remote_acp_redactions: 19,
            automation_runs_7d: 27,
          },
          tag_cooccurrence: [
            { tag_a: 'design', tag_b: 'design-system', count: 14 },
            { tag_a: 'design', tag_b: 'design-tokens', count: 8 },
            { tag_a: 'design-system', tag_b: 'design-tokens', count: 6 },
          ],
          distribution: {
            total_assets: 120,
            total_bytes: 2048000,
            tagged_pct: 85,
            untagged_count: 18,
            by_media_kind: [{ kind: 'image', count: 70 }, { kind: 'document', count: 50 }],
            by_source_type: [{ source: 'local', count: 60 }, { source: 'web', count: 40 }, { source: 'ai_chat', count: 20 }],
            top_tags: [{ tag: 'ai', count: 42 }],
            top_colors: ['#6AA68D', '#D97706'],
            daily_velocity: options.singleDay ? [{ date: '2026-12-07', count: 1 }] : [
              { date: '2026-12-05', count: 6 },
              { date: '2026-12-06', count: 8 },
              { date: '2026-12-07', count: 14 },
            ],
          },
          funnel: {
            stages: [
              { stage: 'spark', count: 40, pct: 100 },
              { stage: 'curated', count: 35, pct: 88 },
              { stage: 'building', count: 20, pct: 50 },
              { stage: 'realized', count: 15, pct: 38 },
              { stage: 'monetized', count: 10, pct: 25 },
            ],
            active_projects: 3,
            realized_projects: 2,
            monetized_packs: 1,
            total_exports: 4,
            total_revenue_cents: 4900,
            currency: 'USD',
            next_actions: [
              { id: 'untagged', kind: 'triage', title: '18 untagged sparks', count: 18, query: '-has:tag' },
            ],
          },
          telemetry: {
            total_mcp_calls: 24,
            total_skill_runs: 6,
            total_cli_cmds: 11,
            proposals_applied: 5,
            adoption_pct: 83,
            avg_latency_ms: 1,
            top_tools: [{ name: 'weft_find', calls: 15, avg_ms: 1, error_count: 0 }],
            by_skill: [],
            recent_events: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/tags')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              key: 'ai',
              ns: 'tag',
              value: 'ai',
              count: 42,
              pinned: true,
              palette: ['#2563eb', '#059669'],
              preview_assets: [
                {
                  id: 'ast_1',
                  title: 'Prompt Architecture',
                  media_kind: 'document',
                  mime_type: 'text/markdown',
                },
                {
                  id: 'ast_2',
                  title: 'Swiss Grid Poster',
                  media_kind: 'image',
                  mime_type: 'image/png',
                  palette: ['#6AA68D'],
                },
              ],
            },
          ],
          groups: [{ id: 'grp_1', name: 'Topics', color: '#2563eb' }],
          untagged_count: 18,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/v1/projects/prj_01/pack-audit') {
      return new Response(
        JSON.stringify({
          project_id: 'prj_01',
          eligible_count: 6,
          skipped_private_count: 1,
          total_bytes: 18432,
          has_cover: true,
          has_summary: true,
          has_checkout_url: false,
          ready_to_ship: true,
          warnings: ['1 private asset excluded'],
          items: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/projects/prj_01/showcase.html')) {
      const isBilingual = url.includes('locale=bilingual')
      return new Response(
        isBilingual
          ? '<!doctype html><html><body><h1>Warm Paper UI Kit · 暖纸套件</h1><button>中 / EN</button></body></html>'
          : '<!doctype html><html><body><h1>Warm Paper UI Kit</h1><p>$29 · Personal</p></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      )
    }
    if (url.startsWith('/api/v1/projects')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'prj_01',
              slug: 'paper-ui-kit',
              title: 'Warm Paper UI Kit',
              summary: 'Hairline design system',
              stage: 'monetized',
              markdown_doc: '# Spec\nRef weft://asset/ast_1',
              license_tier: 'paid',
              price_cents: 2900,
              currency: 'USD',
              sales_count: 3,
              revenue_cents: 8700,
              export_count: 2,
              revision: 1,
              created_at: '2026-12-07T00:00:00Z',
              updated_at: '2026-12-07T00:00:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/skills')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'sk_1',
              slug: 'distill-sparks',
              name: 'Distill Sparks',
              description: 'Cluster and summarize raw Sparks',
              system_prompt: 'Distill sparks',
              builtin: true,
              enabled: true,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.startsWith('/api/v1/mcp/status')) {
      return new Response(
        JSON.stringify({
          protocol_version: '2024-11-05',
          http_endpoint: '/api/v1/mcp',
          tool_count: 10,
          tools: [{ name: 'weft_find', description: 'Search assets', read_only: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response(JSON.stringify({ items: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
}

describe('Creator Insights, Tags, Monetize & AI/MCP lazy routes', () => {
  it('follows a directory link through asynchronous loading and moves the keyboard to the chosen heading', async () => {
    mockApiFetch([])
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/insights#insights-days']}><StudioRoutes /></MemoryRouter>
      </QueryClientProvider>,
    )
    const days = await screen.findByTestId('insights-days-part')
    expect(within(days).getByRole('heading', { name: 'Last 30 days' })).toHaveFocus()
    expect(screen.getByTestId('insights-rail-days')).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByTestId('insights-rail-tools'))
    expect(within(screen.getByTestId('insights-tools')).getByRole('heading', { name: 'Agents and automation' })).toHaveFocus()
    expect(screen.getByTestId('insights-rail-tools')).toHaveAttribute('aria-current', 'page')
  })

  it('keeps the delivery directory in sync with the current tab', async () => {
    mockApiFetch([])
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/share']}><StudioRoutes /></MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByTestId('monetize-row-prj_01')
    expect(screen.getByTestId('delivery-rail-works')).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByTestId('delivery-rail-sent'))
    expect(screen.getByTestId('share-tab-sent')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('monetize-tab-packs'))
    expect(screen.getByTestId('delivery-rail-works')).toHaveAttribute('aria-current', 'page')
  })

  it('uses singular labels for one asset on one day and a single unread digest', async () => {
    mockApiFetch([], { singleDay: true })
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/insights']}><StudioRoutes /></MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByTestId('insights-days-part')).toHaveTextContent('1 asset on 1 day.')
    expect(screen.getByTestId('insights-figure-topics')).toHaveTextContent(/1 unread digest$/)
  })

  it('sets the numbers, thirty days, what there is most of and what is under way as parts of one page', async () => {
    const urls: string[] = []
    mockApiFetch(urls)
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/insights']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByTestId('insights-figure-tasks')).toHaveTextContent('Tasks done7 / 123 in progress')
    expect(screen.getByTestId('insights-figure-assets')).toHaveTextContent('Assets12028 in the last 7 days')
    expect(screen.getByTestId('insights-figure-topics')).toHaveTextContent('Topics followed43 unread digests')
    expect(screen.getByTestId('insights-days-part')).toHaveTextContent('28 assets on 3 days.')
    expect(screen.getByTestId('insights-figure-tagged')).toHaveTextContent('85%18 without')
    expect(document.querySelectorAll('[data-testid^="insights-day-"]')).toHaveLength(30)
    expect(screen.getByRole('button', { name: 'Dec 7: 14 assets added, 1 document changed' })).toBeInTheDocument()
    expect(screen.getByTestId('insights-next-untagged')).toHaveTextContent('18 untagged sparks')

    // The most first, except for the steps of the work, which keep their order.
    expect(screen.getByTestId('insights-sources')).toHaveTextContent(/60.*40.*20/)
    expect(screen.getByTestId('insights-stages')).toHaveTextContent('Spark40Curated35Building20Ready15Shipped10')
    expect(screen.getByTestId('insights-pairs')).toHaveTextContent('design + design-system14design + design-tokens8design-system + design-tokens6')
    expect(screen.getByTestId('insights-top-tools')).toHaveTextContent('weft_find')
    expect(screen.getByTestId('insights-tool-agents').closest('.weft-line')).toHaveTextContent('2 of 3 online · 19 secrets held back')
    expect(screen.getByTestId('insights-tool-rules').closest('.weft-line')).toHaveTextContent('27 runs in 7 days')

    const order = ['insights-now', 'insights-days-part', 'insights-next', 'insights-kinds', 'insights-tags', 'insights-docs', 'insights-tasks', 'insights-tools', 'insights-top-tools']
    expect([...document.querySelectorAll('.weft-part')].map((part) => part.getAttribute('data-testid'))).toEqual(order)
    expect(urls.some((u) => u.includes('/api/v1/insights?locale=en'))).toBe(true)
  })

  it('makes supporting-data failures explicit and offers a retry without hiding primary insights', async () => {
    const requestedUrls: string[] = []
    mockApiFetch(requestedUrls, { failTasks: true })
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/insights']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('insights-partial-warning')).toBeInTheDocument()
      expect(screen.getByTestId('insights-page')).toBeInTheDocument()
      expect(screen.getByTestId('insights-now')).toBeInTheDocument()
    })

    const asked = requestedUrls.filter((url) => url.startsWith('/api/v1/tasks')).length
    fireEvent.click(within(screen.getByTestId('insights-partial-warning')).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(requestedUrls.filter((url) => url.startsWith('/api/v1/tasks')).length).toBeGreaterThan(asked))

    const beforeRefresh = requestedUrls.length
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(requestedUrls.length).toBeGreaterThan(beforeRefresh))
    expect(requestedUrls.some((url) => url.startsWith('/api/v1/tasks'))).toBe(true)
    expect(requestedUrls.some((url) => url.startsWith('/api/v1/projects'))).toBe(true)
  })

  it('leads from a line about remote Agents to where they are set', async () => {
    mockApiFetch()
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/insights']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('insights-tool-agents')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('insights-tool-agents'))
    await waitFor(() => {
      expect(screen.getByTestId('settings-agents')).toBeInTheDocument()
    })
  })

  it('renders Tags Visual Gallery & Table toggle, Bilingual Monetize Storefront, and AI/MCP Hub cleanly', async () => {
    const urls: string[] = []
    mockApiFetch(urls)
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Default Tags view is Gallery
    await waitFor(() => {
      expect(screen.getByTestId('tags-page')).toBeInTheDocument()
      expect(screen.getByTestId('tags-gallery-grid')).toBeInTheDocument()
      expect(screen.getByTestId('tag-gallery-card-ai')).toBeInTheDocument()
    })

    // The same tags as an index
    fireEvent.click(screen.getByTestId('tags-view'))
    fireEvent.click(screen.getByTestId('context-menu-item-table'))
    expect(screen.getByTestId('tag-row-ai')).toBeInTheDocument()

    // Deliver is one of the pages behind "More pages" at the top of the side bar
    fireEvent.click(screen.getByRole('button', { name: 'More pages' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Deliver/ }))
    await waitFor(() => {
      expect(screen.getByTestId('monetize-page')).toBeInTheDocument()
      expect(screen.getByTestId('monetize-row-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('pack-audit-badge-prj_01')).toHaveTextContent('6 assets · 18.0 KB')
      const total = screen.getByTestId('monetize-kpi-bento')
      expect(total.textContent).toBe('1 work · 0 assets · exported 2 times')
      expect(total).not.toHaveTextContent('USD')
      expect(total).not.toHaveTextContent('$')
      expect(screen.queryByTestId('price-preset-free-prj_01')).toBeNull()
      expect(screen.queryByTestId('price-preset-usd19-prj_01')).toBeNull()
      expect(screen.queryByTestId('price-preset-usd49-prj_01')).toBeNull()
      expect(screen.queryByTestId('checkout-url-prj_01')).toBeNull()
      expect(screen.queryByTestId('record-sale-prj_01')).toBeNull()
    })

    // This work has everything, so it says nothing about what it still needs
    expect(screen.queryByTestId('work-missing-prj_01')).toBeNull()

    // Open live Storefront Preview modal & test locale switching (bilingual)
    fireEvent.click(screen.getByTestId('monetize-preview-prj_01'))
    await waitFor(() => {
      const iframe = screen.getByTestId('storefront-preview-iframe')
      expect(iframe).toBeInTheDocument()
      expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
      expect(iframe.getAttribute('sandbox')).not.toContain('same-origin')
      expect(iframe.getAttribute('srcdoc')).toContain('Warm Paper UI Kit')
      expect(screen.getByTestId('download-storefront-html')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('storefront-locale-bilingual'))
    await waitFor(() => {
      const iframe = screen.getByTestId('storefront-preview-iframe')
      expect(iframe.getAttribute('srcdoc')).toContain('中 / EN')
    })
    expect(urls.some((u) => u.includes('/api/v1/projects/prj_01/showcase.html?locale=bilingual'))).toBe(true)

    fireEvent.click(screen.getByTestId('storefront-viewport-mobile'))
    expect(screen.getByTestId('storefront-preview-iframe')).toHaveStyle({ width: '390px' })

    // Close modal before navigating
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByTestId('storefront-preview-modal')).not.toBeInTheDocument()
    })

    // The button of that menu now says which of its pages is open
    fireEvent.click(within(screen.getByRole('group', { name: 'Pages' })).getByRole('button', { name: 'Deliver' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }))
    await waitFor(() => {
      expect(screen.getByTestId('settings-appearance')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('settings-rail-connections'))
    await waitFor(() => {
      expect(screen.getByText('weft_find')).toBeInTheDocument()
    })
  })
})
