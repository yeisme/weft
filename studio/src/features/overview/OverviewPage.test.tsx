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
}

beforeEach(() => {
  setStudioLocale('zh-CN')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('OverviewPage Executive Production Dashboard with Recharts', () => {
  it('renders active episode hero, 4 KPI pills, 2x2 charts, and clickable vault color spectrum', async () => {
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

    expect(screen.getByTestId('chart-drama-stages')).toBeInTheDocument()
    expect(screen.getByTestId('chart-template-ecosystem')).toBeInTheDocument()
    expect(screen.getByTestId('vault-spectrum-card')).toBeInTheDocument()
    expect(screen.getByTestId('chart-evidence-trend')).toBeInTheDocument()

    // Click first color swatch in spectrum -> navigates to /vault?color=%2310332A
    fireEvent.click(screen.getByTestId('spectrum-swatch-0'))
    await waitFor(() => {
      expect(screen.getByTestId('location-echo')).toHaveTextContent('/vault?color=%2310332A')
    })
  })
})
