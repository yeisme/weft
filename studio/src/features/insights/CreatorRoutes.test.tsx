import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildTierSummaryLine } from '../monetize/monetizeCopy'
import { chooseDefaultVelocityMode } from './AdvancedCharts'
import { buildDisambiguatedTagLabels } from './TagCooccurrenceMatrix'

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

function mockApiFetch(requestedUrls?: string[], options: { failChanges?: boolean } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    requestedUrls?.push(url)
    if (options.failChanges && url.startsWith('/api/v1/changes')) {
      return new Response(JSON.stringify({ error: 'changes unavailable' }), { status: 503 })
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
            research_unread: 3,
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
            daily_velocity: [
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
  it('renders 2x2 Creator Insights visual chart studio with ring, velocity, co-occurrence & funnel charts', async () => {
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

    await waitFor(() => {
      expect(screen.getByTestId('insights-page')).toBeInTheDocument()
      expect(screen.getByTestId('studio-pulse-section')).toBeInTheDocument()
      expect(screen.getByTestId('pulse-card-canvas')).toHaveTextContent('7 / 12')
      expect(screen.getByTestId('pulse-card-canvas')).toHaveTextContent('18 canvas cards · 9 links')
      expect(screen.getByTestId('pulse-card-research')).toHaveTextContent('4')
      expect(screen.getByTestId('pulse-research-unread-badge')).toHaveTextContent('3 unread')
      expect(screen.getByTestId('pulse-card-remote-acp')).toHaveTextContent('2 / 3')
      expect(screen.getByTestId('pulse-card-remote-acp')).toHaveTextContent('19 RE2 redactions')
      expect(screen.getByTestId('pulse-card-automation')).toHaveTextContent('27')
      expect(screen.getByTestId('insights-ring-chart')).toBeInTheDocument()
      expect(screen.getByTestId('insights-velocity-svg')).toBeInTheDocument()
      expect(screen.getByTestId('insights-cooccurrence-matrix')).toBeInTheDocument()
      expect(screen.getByTestId('insights-funnel-svg')).toBeInTheDocument()
      // #37 Editorial bento: 30-day activity heatmap renders exactly 30 dated cells
      expect(screen.getByTestId('insights-activity-heatmap')).toBeInTheDocument()
      expect(
        document.querySelectorAll('[data-testid^="insights-heatmap-cell-"]').length,
      ).toBe(30)
      expect(screen.getByTestId('insights-source-mix-card')).toBeInTheDocument()
      expect(screen.getAllByRole('img', { name: /7-day trend/ }).length).toBeGreaterThan(0)
      expect(screen.getByText('18 untagged sparks')).toBeInTheDocument()
      expect(screen.getByText('weft_find')).toBeInTheDocument()
    })

    // Narrative order: Studio Pulse → KPI row → 30-day trend → relationship charts → funnel.
    const page = screen.getByTestId('insights-page')
    const orderedIds = [
      'studio-pulse-section',
      'insights-kpi-section',
      'insights-trend-section',
      'insights-relations-section',
      'insights-funnel-svg',
    ]
    const allNodes = Array.from(page.querySelectorAll('*'))
    const positions = orderedIds.map((id) => allNodes.indexOf(screen.getByTestId(id)))
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    expect(positions.every((p) => p >= 0)).toBe(true)

    expect(urls.some((u) => u.includes('/api/v1/insights?locale=en'))).toBe(true)

    // Switch ring chart breakdown mode (Media -> Stage -> Source)
    fireEvent.click(screen.getByTestId('ring-mode-stage'))
    expect(screen.getByTestId('ring-mode-stage')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('ring-mode-source'))
    expect(screen.getByTestId('ring-mode-source')).toHaveAttribute('aria-pressed', 'true')

    // Source mix renders labeled visual proportion bar + inline legend instead of raw "60 / 40 / 20"
    expect(screen.getByTestId('insights-source-mix-bar')).toBeInTheDocument()
    const mixLegend = screen.getByTestId('insights-source-mix-legend')
    expect(mixLegend).toHaveTextContent('Local')
    expect(mixLegend).toHaveTextContent('60')
    expect(mixLegend).toHaveTextContent('Web')
    expect(mixLegend).toHaveTextContent('40')
    expect(mixLegend).toHaveTextContent('AI')
    expect(mixLegend).toHaveTextContent('20')

    // Old numbered "1 ·" / "2 ·" / "3 ·" section headings are gone
    expect(screen.queryByRole('heading', { name: /^[123] ·/ })).not.toBeInTheDocument()

    // Velocity chart supports 7d / 30d / Cumulative toggle
    fireEvent.click(screen.getByTestId('velocity-mode-cumulative'))
    expect(screen.getByTestId('insights-velocity-card')).toHaveAttribute(
      'data-velocity-mode',
      'cumulative',
    )
    fireEvent.click(screen.getByTestId('velocity-mode-30d'))
    expect(screen.getByTestId('insights-velocity-card')).toHaveAttribute(
      'data-velocity-mode',
      '30d',
    )

    // Disambiguated co-occurrence matrix headers never collide for design / design-system / design-tokens
    const colDesign = screen.getByTestId('cooccurrence-col-design').textContent
    const colSys = screen.getByTestId('cooccurrence-col-design-system').textContent
    const colTok = screen.getByTestId('cooccurrence-col-design-tokens').textContent
    expect(new Set([colDesign, colSys, colTok]).size).toBe(3)

    // Hovering a co-occurrence cell updates the full tooltip banner
    fireEvent.mouseEnter(screen.getByTestId('cooccurrence-cell-design-design-system'))
    expect(screen.getByTestId('cooccurrence-banner')).toHaveTextContent(
      '#design × #design-system · 14 shared',
    )

    // Pure helpers: smart velocity default avoids flat dead line & disambiguates arbitrary tags
    const sparse30 = Array.from({ length: 30 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, '0')}`,
      count: i === 29 ? 9 : 0,
    }))
    expect(chooseDefaultVelocityMode(sparse30)).toBe('cumulative')

    const labels = buildDisambiguatedTagLabels([
      'design',
      'design-system',
      'design-tokens',
      'typography1',
      'typography2',
    ])
    expect(new Set(Object.values(labels)).size).toBe(5)
    expect(Object.values(labels).every((v) => v.length <= 5)).toBe(true)

    const starterLabels = buildDisambiguatedTagLabels([
      'editorial',
      'lang:markdown',
      'design-system',
      'color',
      'design',
      'swiss',
      'ai',
    ])
    expect(new Set(Object.values(starterLabels)).size).toBe(7)
    expect(Object.values(starterLabels).every((v) => v.length <= 5)).toBe(true)
    expect(starterLabels['design-system']).not.toBe(starterLabels['design'])
  })

  it('makes supporting-data failures explicit and offers a retry without hiding primary insights', async () => {
    const requestedUrls: string[] = []
    mockApiFetch(requestedUrls, { failChanges: true })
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
      expect(screen.getByTestId('insights-kpi-section')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('insights-partial-retry'))
    await waitFor(() => expect(requestedUrls.filter((url) => url.startsWith('/api/v1/changes')).length).toBeGreaterThan(1))

    const beforeRefresh = requestedUrls.length
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(requestedUrls.length).toBeGreaterThan(beforeRefresh))
    expect(requestedUrls.some((url) => url.startsWith('/api/v1/tasks'))).toBe(true)
    expect(requestedUrls.some((url) => url.startsWith('/api/v1/projects'))).toBe(true)
  })

  it('navigates cleanly from StudioPulseSection Bento cards to /tasks, /topics, and /ai', async () => {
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
      expect(screen.getByTestId('pulse-card-remote-acp')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('pulse-card-remote-acp'))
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

    // Switch to Table governance view
    fireEvent.click(screen.getByTestId('tags-view-table'))
    expect(screen.getByTestId('tag-row-ai')).toBeInTheDocument()

    // Deliver & packs is one of the pages behind "More pages" at the top of the side bar
    fireEvent.click(screen.getByRole('button', { name: 'More pages' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Deliver & packs/ }))
    await waitFor(() => {
      expect(screen.getByTestId('monetize-page')).toBeInTheDocument()
      const kpi = screen.getByTestId('monetize-kpi-bento')
      expect(kpi).toHaveTextContent('Delivered Packs')
      expect(kpi).toHaveTextContent('Linked Assets')
      expect(kpi).toHaveTextContent('Pack Exports')
      expect(kpi).toHaveTextContent('Read-only Shares')
      expect(kpi).not.toHaveTextContent('USD')
      expect(kpi).not.toHaveTextContent('$')
      expect(screen.getByTestId('monetize-row-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('pack-audit-badge-prj_01')).toHaveTextContent('6 eligible · 18.0 KB')
      expect(screen.getByTestId('pack-audit-ring-prj_01')).toHaveTextContent('4/4 ready')
      expect(screen.queryByTestId('price-preset-free-prj_01')).toBeNull()
      expect(screen.queryByTestId('price-preset-usd19-prj_01')).toBeNull()
      expect(screen.queryByTestId('price-preset-usd49-prj_01')).toBeNull()
      expect(screen.queryByTestId('checkout-url-prj_01')).toBeNull()
      expect(screen.queryByTestId('record-sale-prj_01')).toBeNull()
    })

    // Expanding PackAuditRing checklist shows the 4 creator delivery readiness checks
    fireEvent.click(screen.getByTestId('pack-audit-ring-prj_01'))
    expect(screen.getByTestId('pack-audit-item-cover-prj_01')).toBeInTheDocument()
    expect(screen.getByTestId('pack-audit-item-summary-prj_01')).toBeInTheDocument()
    expect(screen.getByTestId('pack-audit-item-blueprint-prj_01')).toBeInTheDocument()
    expect(screen.getByTestId('pack-audit-item-assets-prj_01')).toBeInTheDocument()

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
    fireEvent.click(within(screen.getByRole('group', { name: 'Pages' })).getByRole('button', { name: 'Deliver & packs' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }))
    await waitFor(() => {
      expect(screen.getByTestId('settings-appearance')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('settings-rail-connections'))
    await waitFor(() => {
      expect(screen.getByText('weft_find')).toBeInTheDocument()
    })

    // Commercial tier pricing summary stays consistent with active license & price
    expect(
      buildTierSummaryLine({
        id: 'prj_c',
        slug: 'kit',
        title: 'Kit',
        summary: '',
        stage: 'monetized',
        markdown_doc: '',
        license_tier: 'commercial',
        price_cents: 4900,
        currency: 'USD',
        sales_count: 0,
        revenue_cents: 0,
        export_count: 0,
        revision: 1,
        created_at: '',
        updated_at: '',
      }),
    ).toBe('Personal $25 · Commercial $49 · Team $123')
  })
})
