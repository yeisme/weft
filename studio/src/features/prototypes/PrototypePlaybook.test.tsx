import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as playbookApi from '../../api/endpoints/playbook'
import * as protoApi from '../../api/endpoints/prototypes'
import { AgentThreadBubble } from '../ai/AgentThreadBubble'
import { PlaybookRail } from '../../app/rail/PlaybookRail'
import { PlaybookPage } from '../playbook/PlaybookPage'
import { PrototypesPage } from './PrototypesPage'

vi.mock('../../api/endpoints/prototypes', async () => {
  const actual = await vi.importActual<typeof protoApi>('../../api/endpoints/prototypes')
  return { ...actual, listPrototypes: vi.fn(), listDesignSystems: vi.fn(), issueScreenPreviewCap: vi.fn() }
})

vi.mock('../../api/endpoints/playbook', async () => {
  const actual = await vi.importActual<typeof playbookApi>('../../api/endpoints/playbook')
  return {
    ...actual,
    listPatternCards: vi.fn(),
    listPromptRecipes: vi.fn(),
    listTasteRules: vi.fn(),
    getTasteMD: vi.fn(),
    listDistillInbox: vi.fn(),
    renderPromptRecipe: vi.fn(),
    approveDistillInbox: vi.fn(),
  }
})

function wrap(ui: React.ReactNode, initialEntries: string[] = ['/']) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

const sampleDS: protoApi.DesignSystemDTO = {
  id: 'ds_swiss',
  slug: 'swiss-paper',
  name: 'Swiss Paper',
  category: 'editorial',
  summary: 'Warm archival Swiss design tokens',
  source_kind: 'builtin',
  design_md: '# Swiss Paper\n- bg: #FBF9F5',
  tokens_css: ':root { --ds-bg: #FBF9F5; }',
  tokens: {
    color_mode: 'light',
    colors: { bg: '#FBF9F5', surface: '#FFFFFF', ink: '#141413', primary: '#141413', primary_fg: '#FFFFFF', line: '#E5E1D8' },
    typography: { body_font: '"Inter", sans-serif' },
    shape: { radius_sm: '6px', radius_md: '12px' },
    spacing: { unit: '4px' },
  },
  is_default: true,
  revision: 1,
  created_at: '2026-12-14T00:00:00Z',
  updated_at: '2026-12-14T00:00:00Z',
}

const sampleProto: protoApi.PrototypeDTO = {
  id: 'prt_1',
  slug: 'saas-pricing',
  title: 'SaaS Pricing Flow',
  summary: 'Interactive billing toggle and checkout flow',
  artifact_kind: 'prototype',
  device_type: 'desktop',
  design_system_id: 'ds_swiss',
  linked_asset_ids: [],
  linked_pattern_ids: [],
  flow: [],
  tweaks_state: { radius: 12 },
  agent_id: 'weft-byok',
  tags: ['feature:pricing'],
  active_revision: 1,
  screens: [
    {
      id: 'scr_1',
      prototype_id: 'prt_1',
      title: 'Overview',
      slug: 'overview',
      device_type: 'desktop',
      position: 0,
      x: 0,
      y: 0,
      w: 1280,
      h: 800,
      html: '<main><h1>Pricing</h1></main>',
      tweaks_schema: [{ key: 'radius', label: 'Card Radius', kind: 'range', css_var: '--ds-radius-md', default: 12, min: 0, max: 24, unit: 'px' }],
      states: ['default', 'loading', 'empty', 'error'],
      revision: 1,
      created_at: '2026-12-14T00:00:00Z',
      updated_at: '2026-12-14T00:00:00Z',
    },
  ],
  created_at: '2026-12-14T00:00:00Z',
  updated_at: '2026-12-14T00:00:00Z',
}

describe('the wall of prototypes and the playbook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(protoApi.listDesignSystems).mockResolvedValue({ items: [sampleDS], total: 1 })
    vi.mocked(protoApi.listPrototypes).mockResolvedValue({ items: [sampleProto], total: 1 })
    vi.mocked(protoApi.issueScreenPreviewCap).mockResolvedValue({ url: '/api/v1/prototype-preview/cap-test', bridge_nonce: 'nonce-123', expires_at: '2026-12-15T00:00:00Z', stripped_external_scripts: 0, compat_css_active: true })

    vi.mocked(playbookApi.listPatternCards).mockResolvedValue({
      items: [
        {
          id: 'pat_1',
          slug: 'dual-cycle-pricing',
          title: 'Dual-Cycle Pricing Matrix',
          summary: 'Monthly/annual toggle with clear tier anchoring',
          user_flow: ['Toggle cadence', 'Compare tiers'],
          states_matrix: { default: 'Active', empty: 'Fallback' },
          layout_notes_md: '',
          acceptance: ['WCAG AA contrast'],
          source_asset_ids: [],
          tags: ['feature:pricing'],
          rating: 5,
          use_count: 3,
          visibility: 'workspace',
          created_at: '2026-12-14T00:00:00Z',
          updated_at: '2026-12-14T00:00:00Z',
        },
      ],
      total: 1,
    })
    vi.mocked(playbookApi.listPromptRecipes).mockResolvedValue({
      items: [
        {
          id: 'prm_1',
          slug: 'saas-flow',
          title: 'SaaS Multi-Screen Flow',
          summary: 'Builds clickable multi-screen prototype',
          category: 'prototype',
          template_body: 'Design {{product_name}} pricing flow',
          variables: [{ name: 'product_name', label: 'Product', default: 'Weft' }],
          target_surface: 'prototype',
          source_kind: 'manual',
          tags: ['feature:pricing'],
          rating: 5,
          use_count: 2,
          visibility: 'workspace',
          created_at: '2026-12-14T00:00:00Z',
          updated_at: '2026-12-14T00:00:00Z',
        },
      ],
      total: 1,
    })
    vi.mocked(playbookApi.listTasteRules).mockResolvedValue({
      items: [
        {
          id: 'tst_1',
          kind: 'avoid',
          scope: 'global',
          title: 'No generic neon gradients',
          rule_text: 'Use crisp hairline borders instead of neon glows.',
          evidence_refs: [],
          confidence: 0.9,
          enabled: true,
          private_only: true,
          created_at: '2026-12-14T00:00:00Z',
          updated_at: '2026-12-14T00:00:00Z',
        },
      ],
      total: 1,
    })
    vi.mocked(playbookApi.getTasteMD).mockResolvedValue({
      markdown: '# Personal Taste Memory (TASTE.md)\n- Avoid generic neon gradients',
    })
    vi.mocked(playbookApi.listDistillInbox).mockResolvedValue({
      items: [
        {
          id: 'inb_1',
          proposal_kind: 'pattern_card',
          trigger_source: 'prototype_finish',
          title: 'Proposed Pricing Flow Pattern',
          summary: 'Distilled from SaaS Pricing Flow',
          payload: {},
          source_refs: [],
          status: 'pending',
          created_at: '2026-12-14T00:00:00Z',
          updated_at: '2026-12-14T00:00:00Z',
        },
      ],
      total: 1,
    })
    vi.mocked(playbookApi.renderPromptRecipe).mockResolvedValue({
      recipe_id: 'prm_1',
      rendered: 'Design Acme pricing flow',
      used_vars: { product_name: 'Acme' },
      use_count: 3,
    })
    vi.mocked(playbookApi.approveDistillInbox).mockResolvedValue({ committed_id: 'pat_2' })
  })

  afterEach(() => {
    cleanup()
  })

  it('renders Prototypes hub and switches to Design System Specimen Studio', async () => {
    wrap(<PrototypesPage />)
    await waitFor(() => expect(screen.getByTestId('proto-card-prt_1')).toBeTruthy())

    fireEvent.click(screen.getByTestId('proto-tab-ds'))
    await waitFor(() => expect(screen.getByTestId('ds-specimen-preview')).toBeTruthy())
    expect(screen.getByTestId('ds-card-swiss-paper')).toBeTruthy()
  })

  it('renders PlaybookPage across Pattern Cards, Prompt Variable Render, Taste Memory, and Distill Inbox', async () => {
    wrap(<><PlaybookRail /><PlaybookPage /></>)
    await waitFor(() => expect(screen.getByTestId('pb-pattern-card-dual-cycle-pricing')).toBeTruthy())

    // Prompt Recipes -> Fill & Render
    fireEvent.click(screen.getByTestId('pb-rail-prompts'))
    await waitFor(() => expect(screen.getByTestId('pb-prompt-card-saas-flow')).toBeTruthy())
    fireEvent.click(screen.getByTestId('pb-render-open-saas-flow'))
    await waitFor(() => expect(screen.getByTestId('pb-render-modal')).toBeTruthy())
    fireEvent.change(screen.getByTestId('pb-var-input-product_name'), { target: { value: 'Acme' } })
    fireEvent.click(screen.getByTestId('pb-render-submit-btn'))
    await waitFor(() => expect(screen.getByTestId('pb-rendered-output').textContent).toContain('Design Acme pricing flow'))

    // Taste Memory
    fireEvent.click(screen.getByTestId('pb-rail-taste'))
    await waitFor(() => expect(screen.getByTestId('pb-taste-md-preview').textContent).toContain('TASTE.md'))

    // Distill Inbox -> Approve
    fireEvent.click(screen.getByTestId('pb-rail-inbox'))
    await waitFor(() => expect(screen.getByTestId('pb-inbox-approve-inb_1')).toBeTruthy())
    fireEvent.click(screen.getByTestId('pb-inbox-approve-inb_1'))
    await waitFor(() => expect(playbookApi.approveDistillInbox).toHaveBeenCalledWith('inb_1'))
  })

  it('keeps the steps of an answer that was given earlier', () => {
    // Persisted tool_calls render inside AgentThreadBubble even with no live StreamTurn
    wrap(
      <AgentThreadBubble
        msg={{
          id: 'msg_persisted',
          session_id: 'ses_1',
          role: 'assistant',
          content_markdown: 'Inspected screen and searched vault.',
          provider_mode: 'live_llm_tools',
          tool_calls: [
            {
              tool: 'weft_search',
              args_summary: 'scope=prototypes',
              status: 'ok',
              duration_ms: 14,
              result_preview: '{"total":1}',
            },
          ],
          created_at: '2026-12-16T00:00:00Z',
        }}
        daemonReadonly={false}
        applyingId={null}
        copied={false}
        onCopy={() => {}}
        onApplyProposal={() => {}}
      />,
    )
    const timeline = screen.getByTestId('agent-step-timeline')
    expect(timeline.textContent).toContain('执行步骤 · 1')
    expect(screen.queryByTestId('agent-tool-step-weft_search')).toBeNull()
    fireEvent.click(timeline.querySelector('button')!)
    expect(screen.getByTestId('agent-tool-step-weft_search').textContent).toContain('14ms')
  })
})
