import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as aiApi from '../../api/endpoints/ai'
import * as playbookApi from '../../api/endpoints/playbook'
import * as protoApi from '../../api/endpoints/prototypes'
import { useUIStore } from '../../state/ui'
import { AgentThreadBubble } from '../ai/AgentThreadBubble'
import { PlaybookRail } from '../../app/rail/PlaybookRail'
import { PlaybookPage } from '../playbook/PlaybookPage'
import { PrototypesPage } from './PrototypesPage'
import { PrototypeWorkbenchPage } from './PrototypeWorkbenchPage'

vi.mock('../../api/endpoints/ai', async () => {
  const actual = await vi.importActual<typeof aiApi>('../../api/endpoints/ai')
  return {
    ...actual,
    listProviders: vi.fn(),
  }
})

vi.mock('../../api/endpoints/prototypes', async () => {
  const actual = await vi.importActual<typeof protoApi>('../../api/endpoints/prototypes')
  return {
    ...actual,
    listPrototypes: vi.fn(),
    listDesignSystems: vi.fn(),
    getPrototype: vi.fn(),
    issueScreenPreviewCap: vi.fn(),
    listPrototypeAnnotations: vi.fn(),
    listScreenRevisions: vi.fn(),
    getScreenRevisionDiff: vi.fn(),
    getScreenObservation: vi.fn(),
    reportScreenObservation: vi.fn(),
    editPrototypeScreen: vi.fn(),
    critiquePrototypeScreen: vi.fn(),
    exportPrototypeHandoff: vi.fn(),
  }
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

/**
 * jsdom has no layout, so the workbench (which sizes its panes from its own measured width, not the
 * window) is told how wide it is. Only the workbench root reports a width; everything else keeps
 * jsdom's all-zero rect.
 */
function mockWorkbenchWidth(width: number) {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const w = this.getAttribute('data-testid') === 'prototype-workbench' ? width : 0
    return { width: w, height: 0, top: 0, left: 0, right: w, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })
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

describe('Prototype Studio & Designer Playbook UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(aiApi.listProviders).mockResolvedValue({ items: [] })
    vi.mocked(protoApi.listDesignSystems).mockResolvedValue({ items: [sampleDS], total: 1 })
    vi.mocked(protoApi.listPrototypes).mockResolvedValue({ items: [sampleProto], total: 1 })
    vi.mocked(protoApi.getPrototype).mockResolvedValue(sampleProto)
    vi.mocked(protoApi.issueScreenPreviewCap).mockResolvedValue({
      url: '/api/v1/prototype-preview/cap-test',
      bridge_nonce: 'nonce-123',
      expires_at: '2026-12-15T00:00:00Z',
      stripped_external_scripts: 0,
      compat_css_active: true,
    })
    vi.mocked(protoApi.listPrototypeAnnotations).mockResolvedValue({ items: [], total: 0 })
    vi.mocked(protoApi.listScreenRevisions).mockResolvedValue({ items: [], total: 0 })
    vi.mocked(protoApi.getScreenObservation).mockResolvedValue({
      prototype_id: 'prt_1',
      screen_id: 'scr_1',
      screen_title: 'Overview',
      screen_slug: 'overview',
      revision: 1,
      static_summary: {
        html_bytes: 120,
        has_viewport_meta: true,
        uses_design_tokens: true,
        external_script_count: 0,
        external_style_count: 0,
        image_count: 0,
        missing_alt_count: 0,
        unlabeled_button_count: 0,
        tweaks_count: 1,
      },
      critique: { mode: 'deterministic', composite: 9.5, scores: {}, issues: [], evaluated_at: '2026-12-16T00:00:00Z' },
    })
    vi.mocked(protoApi.reportScreenObservation).mockImplementation(async (_pid, _sid, obs) => ({
      prototype_id: 'prt_1',
      screen_id: 'scr_1',
      screen_title: 'Overview',
      screen_slug: 'overview',
      revision: 1,
      live_observation: obs,
      static_summary: {
        html_bytes: 120,
        has_viewport_meta: true,
        uses_design_tokens: true,
        external_script_count: 0,
        external_style_count: 0,
        image_count: 0,
        missing_alt_count: 0,
        unlabeled_button_count: 0,
        tweaks_count: 1,
      },
      critique: { mode: 'observed_live', composite: 9.5, scores: {}, issues: [], evaluated_at: '2026-12-16T00:00:00Z' },
    }))
    vi.mocked(protoApi.editPrototypeScreen).mockResolvedValue({
      screen: { ...sampleProto.screens![0], revision: 2 },
      resolved_annotations: 0,
      mode: 'offline_surgical',
    })
    vi.mocked(protoApi.exportPrototypeHandoff).mockResolvedValue({
      prototype_id: 'prt_1',
      title: 'SaaS Pricing Flow',
      files: {
        'PROTOTYPE.md': '# SaaS Pricing Flow',
        'DESIGN.md': '# Swiss Paper',
        'screens/01-overview.html': '<!doctype html><html><body><h1>Overview</h1></body></html>',
      },
    })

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

  it('renders PrototypeWorkbenchPage with opaque sandbox iframe (no allow-same-origin) and Handoff modal', async () => {
    wrap(
      <Routes>
        <Route path="/prototypes/:id" element={<PrototypeWorkbenchPage />} />
      </Routes>,
      ['/prototypes/prt_1'],
    )

    const iframe = await waitFor(() => screen.getByTestId('proto-sandbox-iframe') as HTMLIFrameElement)
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe.getAttribute('src')).toBe('/api/v1/prototype-preview/cap-test')

    fireEvent.click(screen.getByTestId('proto-handoff-btn'))
    await waitFor(() => expect(screen.getByTestId('proto-handoff-modal')).toBeTruthy())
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

  it('supports critique issue Ask Agent prefill, inline revision diff viewer, and persisted tool_calls timeline', async () => {
    const protoWithCritique: protoApi.PrototypeDTO = {
      ...sampleProto,
      project_id: 'prj_demo',
      screens: [
        {
          ...sampleProto.screens![0],
          revision: 2,
          critique: {
            mode: 'hybrid',
            composite: 7.4,
            scores: { accessibility: 6.5 },
            issues: [
              {
                axis: 'accessibility',
                severity: 'high',
                selector: 'button.cta',
                message: 'Contrast ratio 2.4:1 below WCAG AA',
                suggestion: 'Darken foreground text to #141413',
              },
            ],
            evaluated_at: '2026-12-16T00:00:00Z',
          },
        },
      ],
    }
    vi.mocked(protoApi.getPrototype).mockResolvedValue(protoWithCritique)
    vi.mocked(protoApi.listScreenRevisions).mockResolvedValue({
      items: [
        { id: 'rev_2', prototype_id: 'prt_1', screen_id: 'scr_1', revision_no: 2, html_blob_sha256: 'b', diff_summary: 'Auto-fix contrast', created_at: '2026-12-16T00:01:00Z' },
        { id: 'rev_1', prototype_id: 'prt_1', screen_id: 'scr_1', revision_no: 1, html_blob_sha256: 'a', diff_summary: 'Initial', created_at: '2026-12-16T00:00:00Z' },
      ],
      total: 2,
    })
    vi.mocked(protoApi.getScreenRevisionDiff).mockResolvedValue({
      prototype_id: 'prt_1',
      screen_id: 'scr_1',
      from_revision_no: 1,
      to_revision_no: 2,
      added_lines: 1,
      removed_lines: 1,
      summary: '+1 / -1 lines',
      lines: [
        { kind: 'del', old_line: 1, text: '<button class="cta">Old</button>' },
        { kind: 'add', new_line: 1, text: '<button class="cta" aria-label="Buy">New</button>' },
      ],
    })

    useUIStore.setState({ floatingComposerOpen: false, agentContextPrompt: null })
    wrap(
      <Routes>
        <Route path="/prototypes/:id" element={<PrototypeWorkbenchPage />} />
      </Routes>,
      ['/prototypes/prt_1'],
    )

    // Source Doc link appears when prototype links back to a Build project
    await waitFor(() => expect(screen.getByTestId('proto-source-project-link')).toBeTruthy())

    // Clicking "Ask Agent" on a critique issue prefills FloatingAgentBar prompt with exact selector
    const askBtn = await waitFor(() => screen.getByTestId('proto-issue-ask-agent-0'))
    fireEvent.click(askBtn)
    expect(useUIStore.getState().floatingComposerOpen).toBe(true)
    expect(useUIStore.getState().agentContextPrompt).toContain('button.cta')

    // Switching to Code tab and clicking Diff renders real +/- lines
    fireEvent.click(screen.getByTestId('proto-insp-code'))
    const diffBtn = await waitFor(() => screen.getByTestId('proto-diff-rev-1'))
    fireEvent.click(diffBtn)
    const diffPanel = await waitFor(() => screen.getByTestId('proto-revision-diff-panel'))
    expect(diffPanel.textContent).toContain('+1')
    expect(diffPanel.textContent).toContain('-1')
    expect(diffPanel.textContent).toContain('aria-label="Buy"')

    cleanup()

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

  it('supports collapsible rails, Visual Block Kit insertion, engine indicator, live DOM dimensions (never 0x0), and standalone HTML download', async () => {
    // 1. A 1000px workbench (medium layout) collapses the ScreenTreeRail into a header screen picker;
    //    both rails still toggle. The layout follows the measured workbench width, not the window.
    const widthSpy = mockWorkbenchWidth(1000)

    // Simulate zero-dim backend observation first to verify 0x0 is never displayed
    vi.mocked(protoApi.getScreenObservation).mockResolvedValueOnce({
      prototype_id: 'prt_1',
      screen_id: 'scr_1',
      screen_title: 'Overview',
      screen_slug: 'overview',
      revision: 1,
      live_observation: {
        viewport_width: 0,
        viewport_height: 0,
        scroll_width: 0,
        scroll_height: 0,
        horizontal_overflow: false,
        interactive_count: 1,
      },
      static_summary: {
        html_bytes: 120,
        has_viewport_meta: true,
        uses_design_tokens: true,
        external_script_count: 0,
        external_style_count: 0,
        image_count: 0,
        missing_alt_count: 0,
        unlabeled_button_count: 0,
        tweaks_count: 1,
      },
      critique: { mode: 'deterministic', composite: 9.5, scores: {}, issues: [], evaluated_at: '2026-12-16T00:00:00Z' },
    })

    wrap(
      <Routes>
        <Route path="/prototypes/:id" element={<PrototypeWorkbenchPage />} />
        <Route path="/ai" element={<div data-testid="ai-settings-page">AI Settings</div>} />
      </Routes>,
      ['/prototypes/prt_1'],
    )

    const iframe = await waitFor(() => screen.getByTestId('proto-sandbox-iframe') as HTMLIFrameElement)

    // Left screen rail starts collapsed in the medium layout (the header carries a screen picker
    // instead), inspector is open
    expect(screen.getByTestId('prototype-workbench').getAttribute('data-layout')).toBe('medium')
    expect(screen.queryByTestId('proto-screen-rail')).toBeNull()
    expect(screen.getByTestId('proto-screen-picker')).toBeTruthy()
    expect(screen.getByTestId('proto-inspector')).toBeTruthy()
    expect(screen.getByTestId('proto-inspector-resizer')).toBeTruthy()

    // Never shows 0x0 — shows Sampling/采样中 until real non-zero telemetry arrives
    const zeroDims = await waitFor(() => screen.getByTestId('proto-live-dims'))
    expect(zeroDims.textContent).not.toContain('0×0')

    // Emit live non-zero DOM observation from sandbox iframe -> Inspector updates immediately
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: iframe.contentWindow,
          data: {
            nonce: 'nonce-123',
            type: 'weft:proto:observation',
            observation: {
              viewport_width: 960,
              viewport_height: 683,
              scroll_width: 960,
              scroll_height: 683,
              horizontal_overflow: false,
              interactive_count: 4,
            },
          },
        }),
      )
    })
    await waitFor(() => expect(screen.getByTestId('proto-live-dims').textContent).toBe('960×683'))

    // Expand left screen rail and collapse/expand inspector
    fireEvent.click(screen.getByTestId('proto-toggle-screens-btn'))
    await waitFor(() => expect(screen.getByTestId('proto-screen-rail')).toBeTruthy())
    expect(screen.getByTestId('proto-screens-resizer')).toBeTruthy()

    // Local engine indicator pill & banner appear when no provider is configured
    expect(screen.getByTestId('proto-engine-pill').textContent).toMatch(/本地引擎|Local Engine/)
    expect(screen.getByTestId('proto-engine-banner')).toBeTruthy()
    expect(screen.getByTestId('proto-setup-ai-btn')).toBeTruthy()

    // Visual Block Kit 1-click insertion triggers editPrototypeScreen immediately
    fireEvent.click(screen.getByTestId('proto-block-kpi'))
    await waitFor(() =>
      expect(protoApi.editPrototypeScreen).toHaveBeenCalledWith(
        'prt_1',
        'scr_1',
        expect.objectContaining({ apply_queued_pins: false }),
      ),
    )

    // More menu preserves proto-pin-mode-btn cleanly accessible
    fireEvent.click(screen.getByTestId('proto-more-menu-btn'))
    await waitFor(() => expect(screen.getByTestId('proto-pin-mode-btn')).toBeTruthy())
    fireEvent.click(screen.getByTestId('proto-pin-mode-btn'))

    // Collapse inspector
    fireEvent.click(screen.getByTestId('proto-toggle-inspector-btn'))
    await waitFor(() => expect(screen.queryByTestId('proto-inspector')).toBeNull())

    // Handoff modal -> Standalone HTML (.html) Blob download works
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-html')
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    fireEvent.click(screen.getByTestId('proto-handoff-btn'))
    const downloadBtn = await waitFor(() => screen.getByTestId('proto-download-html-btn'))
    fireEvent.click(downloadBtn)
    expect(createUrlSpy).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-html')

    createUrlSpy.mockRestore()
    revokeUrlSpy.mockRestore()
    clickSpy.mockRestore()
    widthSpy.mockRestore()
    cleanup()

    // 2. Live AI engine indicator when a BYOK provider is configured
    vi.mocked(aiApi.listProviders).mockResolvedValueOnce({
      items: [
        {
          id: 'prv_1',
          name: 'OpenAI',
          kind: 'openai',
          default_model: 'gpt-4.1',
          enabled: true,
          is_default: true,
          has_api_key: true,
          created_at: '2026-12-16T00:00:00Z',
          updated_at: '2026-12-16T00:00:00Z',
        },
      ],
    })
    wrap(
      <Routes>
        <Route path="/prototypes/:id" element={<PrototypeWorkbenchPage />} />
      </Routes>,
      ['/prototypes/prt_1'],
    )
    await waitFor(() => expect(screen.getByTestId('proto-engine-pill').textContent).toContain('Live AI · gpt-4.1'))
    expect(screen.getByTestId('proto-engine-banner').textContent).toContain('gpt-4.1')
  })

  it('follows the measured workbench width: wide shows three inline panes, narrow turns the inspector into a Tweaks sheet', async () => {
    // Wide (>= 1100): screens rail | preview | inspector are all inline, no screen picker.
    const wideSpy = mockWorkbenchWidth(1300)
    wrap(
      <Routes>
        <Route path="/prototypes/:id" element={<PrototypeWorkbenchPage />} />
      </Routes>,
      ['/prototypes/prt_1'],
    )
    await waitFor(() => expect(screen.getByTestId('proto-sandbox-iframe')).toBeTruthy())
    expect(screen.getByTestId('prototype-workbench').getAttribute('data-layout')).toBe('wide')
    expect(screen.getByTestId('proto-screen-rail')).toBeTruthy()
    expect(screen.getByTestId('proto-screens-resizer')).toBeTruthy()
    expect(screen.getByTestId('proto-inspector-resizer')).toBeTruthy()
    expect(screen.queryByTestId('proto-screen-picker')).toBeNull()
    wideSpy.mockRestore()
    cleanup()

    // Narrow (< 760): the inspector starts closed and opens as an overlay sheet from the Tweaks button.
    const narrowSpy = mockWorkbenchWidth(600)
    wrap(
      <Routes>
        <Route path="/prototypes/:id" element={<PrototypeWorkbenchPage />} />
      </Routes>,
      ['/prototypes/prt_1'],
    )
    await waitFor(() => expect(screen.getByTestId('proto-sandbox-iframe')).toBeTruthy())
    expect(screen.getByTestId('prototype-workbench').getAttribute('data-layout')).toBe('narrow')
    expect(screen.queryByTestId('proto-inspector')).toBeNull()
    expect(screen.queryByTestId('proto-screen-rail')).toBeNull()
    expect(screen.getByTestId('proto-screen-picker')).toBeTruthy()

    fireEvent.click(screen.getByTestId('proto-toggle-inspector-btn'))
    await waitFor(() => expect(screen.getByTestId('proto-inspector-sheet')).toBeTruthy())
    expect(screen.getByTestId('proto-inspector')).toBeTruthy()
    expect(screen.queryByTestId('proto-inspector-resizer')).toBeNull()
    expect(screen.getByTestId('proto-toggle-inspector-btn').getAttribute('aria-pressed')).toBe('true')

    // The scrim dismisses the sheet, and so does Escape.
    fireEvent.click(screen.getByTestId('proto-sheet-scrim'))
    await waitFor(() => expect(screen.queryByTestId('proto-inspector-sheet')).toBeNull())
    fireEvent.click(screen.getByTestId('proto-toggle-inspector-btn'))
    await waitFor(() => expect(screen.getByTestId('proto-inspector-sheet')).toBeTruthy())
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('proto-inspector-sheet')).toBeNull())

    // Opening the screens rail while the inspector sheet is up swaps sheets (they never stack),
    // and choosing a screen from the rail sheet dismisses it.
    fireEvent.click(screen.getByTestId('proto-toggle-inspector-btn'))
    await waitFor(() => expect(screen.getByTestId('proto-inspector-sheet')).toBeTruthy())
    fireEvent.click(screen.getByTestId('proto-toggle-screens-btn'))
    await waitFor(() => expect(screen.getByTestId('proto-screens-sheet')).toBeTruthy())
    expect(screen.queryByTestId('proto-inspector-sheet')).toBeNull()
    fireEvent.click(screen.getByTestId('proto-screen-item-overview'))
    await waitFor(() => expect(screen.queryByTestId('proto-screens-sheet')).toBeNull())
    narrowSpy.mockRestore()
  })
})
