import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildTierSummaryLine } from '../monetize/monetizeCopy'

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

function mockApiFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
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
          distribution: {
            total_assets: 120,
            total_bytes: 2048000,
            tagged_pct: 85,
            untagged_count: 18,
            by_media_kind: [{ kind: 'image', count: 70 }, { kind: 'document', count: 50 }],
            by_source_type: [{ source: 'local', count: 60 }, { source: 'web', count: 40 }, { source: 'ai_chat', count: 20 }],
            top_tags: [{ tag: 'ai', count: 42 }],
            top_colors: ['#6AA68D', '#D97706'],
            daily_velocity: [{ date: '2026-12-06', count: 8 }, { date: '2026-12-07', count: 14 }],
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
          items: [{ key: 'ai', ns: 'tag', value: 'ai', count: 42, pinned: true }],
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
    if (url === '/api/v1/projects/prj_01/showcase.html') {
      return new Response(
        '<!doctype html><html><body><h1>Warm Paper UI Kit</h1><p>$29 · Personal</p></body></html>',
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
  it('renders 3-in-1 Creator Insights with pure-SVG velocity & funnel charts', async () => {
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
      expect(screen.getByTestId('insights-page')).toBeInTheDocument()
      expect(screen.getByTestId('insights-velocity-svg')).toBeInTheDocument()
      expect(screen.getByTestId('insights-funnel-svg')).toBeInTheDocument()
      expect(screen.getByText('18 untagged sparks')).toBeInTheDocument()
      expect(screen.getByText('weft_find')).toBeInTheDocument()
    })
  })

  it('renders Tags Manager, Monetize Packs, and AI/MCP Hub cleanly', async () => {
    mockApiFetch()
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('tags-page')).toBeInTheDocument()
      expect(screen.getByTestId('tag-row-ai')).toBeInTheDocument()
    })

    // Navigate to Monetize via left rail
    fireEvent.click(screen.getByRole('button', { name: /Monetize/i }))
    await waitFor(() => {
      expect(screen.getByTestId('monetize-page')).toBeInTheDocument()
      expect(screen.getByTestId('monetize-row-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('license-personal-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('license-commercial-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('license-team-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('license-mit-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('pack-audit-badge-prj_01')).toHaveTextContent('6 eligible · 18.0 KB')
      expect(screen.getByTestId('checkout-url-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('record-sale-prj_01')).toBeInTheDocument()
    })

    // Invalid checkout URL shows immediate https:// validation feedback
    fireEvent.change(screen.getByTestId('checkout-url-prj_01'), {
      target: { value: 'javascript:alert(1)' },
    })
    expect(screen.getByText('Checkout URL must start with https://')).toBeInTheDocument()

    // Open live Storefront Preview modal (sandboxed iframe without same-origin + Desktop/Mobile toggle + Download HTML)
    fireEvent.click(screen.getByTestId('monetize-preview-prj_01'))
    await waitFor(() => {
      const iframe = screen.getByTestId('storefront-preview-iframe')
      expect(iframe).toBeInTheDocument()
      expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
      expect(iframe.getAttribute('sandbox')).not.toContain('same-origin')
      expect(iframe.getAttribute('srcdoc')).toContain('Warm Paper UI Kit')
      expect(screen.getByTestId('download-storefront-html')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('storefront-viewport-mobile'))
    expect(screen.getByTestId('storefront-preview-iframe')).toHaveStyle({ width: '390px' })

    // Close modal before navigating
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByTestId('storefront-preview-modal')).not.toBeInTheDocument()
    })

    // Navigate to AI & MCP via left rail
    fireEvent.click(screen.getByRole('button', { name: /AI & MCP/i }))
    await waitFor(() => {
      expect(screen.getByTestId('ai-hub-page')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('ai-tab-mcp'))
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
