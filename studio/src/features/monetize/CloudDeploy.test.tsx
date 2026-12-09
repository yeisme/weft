import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload } from '../../api/sse'
import { StudioRoutes } from '../../app/AppRoutes'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { BrandingControlsCard } from './BrandingControlsCard'

const MOCK_PROJECTS = [
  {
    id: 'prj_01',
    slug: 'warm-paper-kit',
    title: '瑞士暖纸组件包',
    summary: '面向独立创作者的双语设计系统与组件包',
    stage: 'monetized',
    markdown_doc: '# Blueprint\n@[色板规范](weft://asset/ast_1)',
    license_tier: 'paid',
    price_cents: 2900,
    currency: 'USD',
    sales_count: 4,
    revenue_cents: 11600,
    export_count: 2,
    revision: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
  },
]

const BRANDING_PROJECT: CreatorProjectDTO = {
  ...(MOCK_PROJECTS[0] as CreatorProjectDTO),
  hide_branding: false,
  custom_footer: '',
}

const MOCK_PROVIDERS = [
  {
    provider: 'vercel',
    connected: true,
    auth_source: 'token',
    cli_installed: true,
    cli_version: '39.2.0',
    account_label: 'creator-team',
    accounts: [
      { id: 'team_1', name: 'Creator Studio' },
      { id: 'team_2', name: 'Personal' },
    ],
    selected_account_id: 'team_1',
    token_create_url: 'https://vercel.com/account/tokens',
  },
  {
    provider: 'cloudflare',
    connected: false,
    auth_source: 'none',
    cli_installed: false,
    token_create_url: 'https://dash.cloudflare.com/profile/api-tokens',
  },
]

const MOCK_HISTORY = [
  {
    id: 'dep_01',
    provider: 'vercel',
    target_kind: 'project',
    project_id: 'prj_01',
    site_name: 'warm-paper-kit',
    locale: 'bilingual',
    status: 'ready',
    url: 'https://warm-paper-kit.vercel.app',
    account_name: 'Creator Studio',
    duration_ms: 1840,
    created_at: '2026-12-08T09:00:00Z',
    updated_at: '2026-12-08T09:00:02Z',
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

describe('CloudDeploy (/monetize Cloud Deploy tab, Vercel/Cloudflare fast auth, live SSE & PackProductCard shortcut)', () => {
  it('supports Monetize tab switching, Vercel browser OAuth, Cloudflare token connect, live SSE deploy progress, and offline ZIP download', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = []

    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:mock'), writable: true })
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true })
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ method, url, body })

      if (url.startsWith('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({ auth_required: false, authenticated: true, readonly_mode: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/projects/prj_01/pack-audit')) {
        return new Response(
          JSON.stringify({
            project_id: 'prj_01',
            eligible_count: 3,
            skipped_private_count: 0,
            total_bytes: 12000,
            has_cover: true,
            has_summary: true,
            has_checkout_url: false,
            ready_to_ship: true,
            warnings: [],
            items: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/projects')) {
        return new Response(JSON.stringify({ items: MOCK_PROJECTS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/deploy/providers') {
        return new Response(JSON.stringify({ items: MOCK_PROVIDERS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/deploy/providers/vercel:cli-login' && method === 'POST') {
        return new Response(
          JSON.stringify({
            started: true,
            cli_installed: true,
            login_url: 'https://vercel.com/oauth/device?user_code=ABCD-1234',
            user_code: 'ABCD-1234',
            status: 'pending',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/deploy/providers/cloudflare:connect' && method === 'POST') {
        return new Response(
          JSON.stringify({
            provider: 'cloudflare',
            connected: true,
            auth_source: 'token',
            cli_installed: false,
            account_label: 'CF Account',
            accounts: [{ id: 'cf_acc_1', name: 'CF Account' }],
            selected_account_id: 'cf_acc_1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url === '/api/v1/deploy/run' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'dep_live_1',
            provider: body?.provider || 'vercel',
            target_kind: body?.target_kind || 'hub',
            site_name: body?.site_name || 'weft-creator-hub',
            locale: body?.locale || 'bilingual',
            status: 'ready',
            url: 'https://weft-creator-hub.vercel.app',
            duration_ms: 980,
            created_at: '2026-12-08T10:00:00Z',
            updated_at: '2026-12-08T10:00:01Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/deploy/history')) {
        return new Response(JSON.stringify({ items: MOCK_HISTORY }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.startsWith('/api/v1/deploy/bundle.zip')) {
        return new Response(new Blob(['PK\x03\x04mockzip'], { type: 'application/zip' }), {
          status: 200,
          headers: { 'Content-Type': 'application/zip' },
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
        <MemoryRouter initialEntries={['/monetize']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Product Shelf renders first with 1-Click Deploy shortcut button on PackProductCard
    await waitFor(() => {
      expect(screen.getByTestId('monetize-row-prj_01')).toBeInTheDocument()
      expect(screen.getByTestId('monetize-deploy-prj_01')).toBeInTheDocument()
    })

    // Click PackProductCard quick deploy shortcut -> opens DeployQuickModal
    fireEvent.click(screen.getByTestId('monetize-deploy-prj_01'))
    await waitFor(() => {
      expect(screen.getByTestId('deploy-quick-modal')).toBeInTheDocument()
    })
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByTestId('deploy-quick-modal')).not.toBeInTheDocument()
    })

    // Switch to Cloud Deploy tab
    fireEvent.click(screen.getByTestId('monetize-tab-deploy'))
    await waitFor(() => {
      expect(screen.getByTestId('cloud-deploy-panel')).toBeInTheDocument()
      expect(screen.getByTestId('deploy-provider-card-vercel')).toBeInTheDocument()
      expect(screen.getByTestId('deploy-provider-card-cloudflare')).toBeInTheDocument()
      expect(screen.getByTestId('deploy-history-row-dep_01')).toBeInTheDocument()
    })

    // Localized provider statuses with zero raw enum leakage and zero native HTML select controls
    expect(document.querySelectorAll('select').length).toBe(0)
    expect(screen.getByTestId('deploy-provider-card-vercel')).toHaveTextContent('已连接')
    expect(screen.getByTestId('deploy-provider-card-cloudflare')).toHaveTextContent('未连接')
    expect(screen.getByTestId('deploy-history-row-dep_01')).toHaveTextContent('已上线')

    // 1) Browser Quick Login (CLI OAuth URL + device code)
    fireEvent.click(screen.getByTestId('deploy-cli-login-vercel'))
    await waitFor(() => {
      expect(screen.getByTestId('deploy-cli-url-vercel')).toHaveAttribute(
        'href',
        'https://vercel.com/oauth/device?user_code=ABCD-1234',
      )
      expect(screen.getByTestId('deploy-cli-panel-vercel')).toHaveTextContent('ABCD-1234')
    })

    // 2) Inline Token Quick Connect on Cloudflare
    fireEvent.click(screen.getByTestId('deploy-token-toggle-cloudflare'))
    fireEvent.change(screen.getByTestId('deploy-token-input-cloudflare'), {
      target: { value: 'cf_secret_token_xyz' },
    })
    fireEvent.click(screen.getByTestId('deploy-token-submit-cloudflare'))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url === '/api/v1/deploy/providers/cloudflare:connect' &&
            (c.body as { token: string }).token === 'cf_secret_token_xyz',
        ),
      ).toBe(true)
    })

    // 3) Trigger 1-Click Deploy + stream live deploy.progress SSE step
    fireEvent.click(screen.getByTestId('deploy-run-btn'))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v1/deploy/run')).toBe(true)
    })

    act(() => {
      handleSSEPayload(
        'deploy.progress',
        JSON.stringify({
          provider: 'vercel',
          step: 'cli_login',
          status: 'awaiting_browser',
          login_url: 'https://vercel.com/oauth/device?user_code=ABCD-1234',
          message: 'CLI OAuth login status line',
        }),
        qc,
      )
      handleSSEPayload(
        'deploy.progress',
        JSON.stringify({
          provider: 'vercel',
          step: 'upload',
          status: 'building',
          message: '正在上传静态文件至 Vercel…',
          progress: 65,
        }),
        qc,
      )
    })
    await waitFor(() => {
      const box = screen.getByTestId('deploy-live-progress')
      expect(box).toHaveTextContent('正在上传静态文件至 Vercel…')
      expect(box).toHaveTextContent('65%')
      expect(box).not.toHaveTextContent('CLI OAuth login status line')
    })

    // 4) Download Offline Deploy Bundle ZIP (zero accounts required)
    fireEvent.click(screen.getByTestId('deploy-download-zip-btn'))
    await waitFor(() => {
      expect(calls.some((c) => c.url.startsWith('/api/v1/deploy/bundle.zip'))).toBe(true)
    })
  })

  it('opens the gentle Pro gate when a free creator toggles branding', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ method, url, body })
      if (url === '/api/v1/license/status') {
        return Response.json({
          tier: 'free', pro_active: false, trial_active: false, trial_days_left: 0,
          trial_used: false, source: 'none', entitlement_mode: 'enforced',
          limits: { max_sync_peers: 2, max_research_watches: 1, max_workspaces: 1, remote_acp: false, white_label_branding: false },
          usage: { sync_peers: 0, research_watches: 0, workspaces: 1, remote_acp_nodes: 0 },
        })
      }
      return Response.json({ items: [] })
    })
    const freeClient = createStudioQueryClient()
    render(<QueryClientProvider client={freeClient}><BrandingControlsCard project={BRANDING_PROJECT} /></QueryClientProvider>)
    await waitFor(() => expect(screen.getByTestId('branding-hide-toggle')).toBeEnabled())
    fireEvent.click(screen.getByTestId('branding-hide-toggle'))
    expect(useUIStore.getState().authModal).toMatchObject({ open: true, tab: 'license', reasonFeature: 'white_label_branding' })
  })

  it('patches hide_branding and custom_footer for an active Pro license', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method || 'GET'
      const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ method, url, body })
      if (url === '/api/v1/license/status') {
        return Response.json({
          tier: 'pro', pro_active: true, trial_active: false, trial_days_left: 0,
          trial_used: false, source: 'account', entitlement_mode: 'enforced',
          limits: { max_sync_peers: 10, max_research_watches: 20, max_workspaces: 10, remote_acp: true, white_label_branding: true },
          usage: { sync_peers: 0, research_watches: 0, workspaces: 1, remote_acp_nodes: 0 },
        })
      }
      if (url === '/api/v1/projects/prj_01' && method === 'PATCH') return Response.json({ ...BRANDING_PROJECT, ...body })
      return Response.json({ items: [] })
    })
    render(<QueryClientProvider client={createStudioQueryClient()}><BrandingControlsCard project={BRANDING_PROJECT} /></QueryClientProvider>)
    await waitFor(() => expect(screen.getByTestId('branding-hide-toggle')).toBeEnabled())
    fireEvent.change(screen.getByLabelText('自定义页脚文案'), { target: { value: '© 2026 Weft Studio' } })
    fireEvent.click(screen.getByTestId('branding-hide-toggle'))
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH' && call.url === '/api/v1/projects/prj_01' && JSON.stringify(call.body) === JSON.stringify({ hide_branding: true, custom_footer: '© 2026 Weft Studio' }))).toBe(true))
  })
})
