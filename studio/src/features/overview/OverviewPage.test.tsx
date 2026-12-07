import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { OverviewPage } from './OverviewPage'

vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('recharts')>()
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <div style={{ width: 320, height: 200 }}>{children}</div>
    ),
  }
})

function LocationEcho() {
  const loc = useLocation()
  return <div data-testid="location-echo">{`${loc.pathname}${loc.search}`}</div>
}

const ANALYTICS_FIXTURE = {
  repo_id: 'official',
  summary: {
    drama_project_count: 2,
    drama_completion_pct: 72,
    local_template_count: 104,
    remote_source_count: 1,
    remote_pack_count: 6,
    vault_asset_count: 14,
    vault_approved_pct: 86,
    evidence_count: 9,
  },
  drama_stages: [
    { stage: 'story', total: 2, ready: 2, approved: 1 },
    { stage: 'character', total: 2, ready: 1, approved: 0 },
    { stage: 'scene', total: 1, ready: 1, approved: 0 },
    { stage: 'shot', total: 2, ready: 1, approved: 0 },
    { stage: 'audio', total: 1, ready: 0, approved: 0 },
  ],
  template_categories: [
    { value: 'video', count: 19 },
    { value: 'image', count: 51 },
    { value: 'writing', count: 14 },
  ],
  template_sources: { local: 104, remote_subscribed: 2, remote_available: 6 },
  vault_spectrum: ['#10332A', '#D9A45B', '#3A4F66'],
  vault_qa: { approved: 12, pending: 2, rejected: 0 },
  vault_aspects: { square: 5, landscape: 2, wide: 4, portrait: 3 },
  evidence_trend: [
    { date: '2026-12-05', total: 4, approved: 3 },
    { date: '2026-12-06', total: 5, approved: 5 },
  ],
  active_project: {
    id: 'prj_abyss_01',
    title: '《雨夜代号：深渊》Ep.01',
    genre: 'cinematic',
    icon: 'clapperboard',
    accent_color: 'amber',
    summary: '新黑色雨夜悬疑开篇',
    revision: 1,
    etag: 'W/"1"',
    created_at: '2026-12-06T00:00:00Z',
    updated_at: '2026-12-06T00:00:00Z',
  },
  m7_insights: {
    radar_dimensions: [
      { axis: 'story', label_zh: '剧本立项', label_en: 'Story', score: 100 },
      { axis: 'character', label_zh: '角色定妆', label_en: 'Character', score: 85 },
      { axis: 'scene', label_zh: '场景光影', label_en: 'Scene', score: 90 },
      { axis: 'shot', label_zh: '分镜视频', label_en: 'Shot', score: 70 },
      { axis: 'audio', label_zh: '音频配音', label_en: 'Audio', score: 50 },
      { axis: 'demos', label_zh: '成品 Demo', label_en: 'Demos', score: 65 },
    ],
    demo_coverage: {
      total_demos: 4,
      templates_with_demo: 4,
      coverage_pct: 12,
      by_media_kind: [
        { kind: 'image', count: 2 },
        { kind: 'interactive', count: 1 },
        { kind: 'document', count: 1 },
      ],
    },
    translation_health: [
      { package: 'video', fresh: 12, stale: 3, missing_zh: 2 },
      { package: 'writing', fresh: 7, stale: 1, missing_zh: 1 },
    ],
    category_treemap: [
      { category: 'image', count: 51, demo_count: 2 },
      { category: 'video', count: 17, demo_count: 3 },
    ],
    media_kinds: [
      { kind: 'image', count: 8 },
      { kind: 'video', count: 1 },
      { kind: 'audio', count: 1 },
      { kind: 'document', count: 2 },
      { kind: 'interactive', count: 2 },
    ],
    export_targets: [
      { target: 'midjourney', count: 3 },
      { target: 'eikona_scaena', count: 2 },
    ],
    agent_mcp_telemetry: {
      total_agent_runs: 4,
      proposals_applied: 2,
      total_mcp_calls: 11,
      top_tools: [{ name: 'weft_template_search', calls: 5, avg_ms: 12, error_count: 0 }],
      by_agent: [{ agent_id: 'drama-director', runs: 4, applied: 2 }],
    },
  },
}

beforeEach(() => {
  setStudioLocale('zh-CN')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('OverviewPage 3-Perspective Darkroom Insights Dashboard', () => {
  it('renders Hero, 4 KPIs, and switches across all 3 perspectives with 6 new Recharts cards & drill-downs', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/analytics/overview')) {
        return new Response(JSON.stringify(ANALYTICS_FIXTURE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/overview']}>
          <Routes>
            <Route element={<Outlet context={{ activeRepoId: 'official', repos: [] }} />}>
              <Route path="/overview" element={<OverviewPage />} />
              <Route path="/vault" element={<LocationEcho />} />
              <Route path="/templates" element={<LocationEcho />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('overview-hero-active')).toHaveTextContent('《雨夜代号：深渊》Ep.01')
    })

    expect(screen.getByTestId('overview-kpi-drama')).toHaveTextContent('2')
    expect(screen.getByTestId('overview-kpi-templates')).toHaveTextContent('110')
    expect(screen.getByTestId('overview-kpi-vault')).toHaveTextContent('14')
    expect(screen.getByTestId('overview-kpi-evidence')).toHaveTextContent('9')

    // Perspective 1 (Default): Production Overview
    expect(screen.getByTestId('chart-drama-health-radar')).toBeInTheDocument()
    expect(screen.getByTestId('chart-export-targets')).toBeInTheDocument()
    expect(screen.getByTestId('chart-drama-stages')).toBeInTheDocument()
    expect(screen.getByTestId('chart-template-ecosystem')).toBeInTheDocument()
    expect(screen.getByTestId('chart-evidence-trend')).toBeInTheDocument()

    // Perspective 2: Templates & Translation Health
    fireEvent.click(screen.getByTestId('overview-perspective-templates'))
    expect(screen.getByTestId('chart-template-treemap')).toBeInTheDocument()
    expect(screen.getByTestId('chart-translation-health')).toBeInTheDocument()

    // Perspective 3: Darkroom & Agent Telemetry
    fireEvent.click(screen.getByTestId('overview-perspective-telemetry'))
    expect(screen.getByTestId('vault-spectrum-card')).toBeInTheDocument()
    expect(screen.getByTestId('chart-media-kinds-matrix')).toBeInTheDocument()
    expect(screen.getByTestId('chart-agent-mcp-telemetry')).toBeInTheDocument()

    // Click first color swatch in spectrum -> navigates to /vault?color=%2310332A
    fireEvent.click(screen.getByTestId('spectrum-swatch-0'))
    await waitFor(() => {
      expect(screen.getByTestId('location-echo')).toHaveTextContent('/vault?color=%2310332A')
    })
  })
})
