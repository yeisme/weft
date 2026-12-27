import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as protoApi from '../../api/endpoints/prototypes'
import type { DesignSystemDTO, PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import * as api from '../../api/endpoints/v3Interop'
import type { DesignLintIssueDTO, DesignLintReportDTO } from '../../api/endpoints/v3Interop'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { DesignLintPanel } from './DesignLintPanel'
import { DesignSystemStudio } from './DesignSystemStudio'
import { DtcgBrandModal } from './DtcgBrandModal'
import { PrototypeInspectorTabs } from './PrototypeInspectorTabs'
import {
  countLintSeverities,
  lintCategoryOptions,
  lintIssueToCritique,
  normalizeLintScore,
  splitLintChannels,
} from './designLintModel'
import { DTCG_SAMPLE, designSystemSwatches, parseJsonDraft } from './dtcgSample'

vi.mock('../../api/endpoints/v3Interop', async () => {
  const actual = await vi.importActual<typeof api>('../../api/endpoints/v3Interop')
  return {
    ...actual,
    lintPrototypeScreen: vi.fn(),
    importDesignSystemDtcg: vi.fn(),
    extractDesignSystemBrand: vi.fn(),
    getDesignSystemTokens: vi.fn(),
  }
})

vi.mock('../../api/endpoints/prototypes', async () => {
  const actual = await vi.importActual<typeof protoApi>('../../api/endpoints/prototypes')
  return { ...actual, listDesignSystems: vi.fn() }
})

// ---- Fixtures ---------------------------------------------------------------------------------

function issue(partial: Partial<DesignLintIssueDTO> & Pick<DesignLintIssueDTO, 'issue_id' | 'rule_id'>): DesignLintIssueDTO {
  return {
    severity: 'warn',
    category: 'layout',
    channel: 'deterministic',
    locator: 'body',
    message: `${partial.rule_id} message`,
    ...partial,
  }
}

const ISSUES: DesignLintIssueDTO[] = [
  issue({ issue_id: 'det-a11y.missing_alt-01', rule_id: 'a11y.missing_alt', severity: 'error', category: 'a11y', locator: 'img.hero' }),
  issue({
    issue_id: 'det-antislop.purple_glow-02',
    rule_id: 'antislop.purple_glow',
    severity: 'warn',
    category: 'antislop',
    locator: 'style',
    message: 'Detected generic purple/neon gradient or glow effect.',
    autofix: {
      supported: true,
      risk_level: 'R1',
      summary: 'Replace purple gradient/glow with var(--ds-surface) and 1px solid var(--ds-line)',
      patch_preview: { old_text: 'linear-gradient(#7c3aed, #db2777)', new_text: 'background: var(--ds-surface)' },
    },
  }),
  issue({ issue_id: 'det-typography.font_fallback-03', rule_id: 'typography.font_fallback', severity: 'info', category: 'typography' }),
  issue({
    issue_id: 'adv-brand.tone-01',
    rule_id: 'brand.tone',
    severity: 'warn',
    category: 'brand',
    channel: 'advisory',
    locator: '.cta',
    message: 'The CTA copy reads louder than the brand voice.',
  }),
]

const REPORT: DesignLintReportDTO = {
  schema: 'yeisme.design-lint.v1',
  domain: 'weft.prototype',
  target_id: 'scr_1',
  revision: '4',
  deterministic: true,
  composite_score: 7.2,
  passed: false,
  issues: ISSUES,
}

const SCREEN = { id: 'scr_1', revision: 4, title: 'Landing' }

function makeDS(id: string, name: string, colors: Record<string, string>): DesignSystemDTO {
  return {
    id,
    slug: id.replace('ds_', ''),
    name,
    category: 'dtcg',
    summary: `${name} summary`,
    source_kind: 'import',
    design_md: `# ${name}`,
    tokens_css: ':root {}',
    tokens: { color_mode: 'light', colors, typography: {}, shape: {}, spacing: {} },
    is_default: false,
    revision: 1,
    created_at: '2026-12-21T00:00:00Z',
    updated_at: '2026-12-21T00:00:00Z',
  }
}

const BASE_DS = makeDS('ds_swiss', 'Swiss Paper', { bg: '#FBF9F5', surface: '#FFFFFF', ink: '#141413', primary: '#141413' })
const CREATED_DS = makeDS('ds_atelier', 'Atelier Paper', {
  bg: '#F6F2EA',
  surface: '#FFFDF8',
  ink: '#231F1B',
  primary: '#B55233',
  line: '#E4DCCD',
})
const SNAPSHOT: api.DesignTokenSnapshotDTO = {
  schema: 'design-token-snapshot',
  source_app: 'weft-inspiration-vault',
  design_system_id: 'ds_atelier',
  slug: 'atelier',
  name: 'Atelier Paper',
  version: '1',
  sha256: '9f2c1d0b7a6e5f4c3b2a19087766554433221100ffeeddccbbaa998877665544',
  theme_axes: { mode: 'light', density: 'comfortable' },
  tokens: { color: { bg: { $type: 'color', $value: '#F6F2EA' } } },
}

// ---- Harness ----------------------------------------------------------------------------------

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return { qc, ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>) }
}

beforeEach(() => {
  vi.clearAllMocks()
  setStudioLocale('en')
  useUIStore.getState().clearToasts()
  vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  vi.mocked(api.lintPrototypeScreen).mockResolvedValue(REPORT)
  vi.mocked(api.importDesignSystemDtcg).mockResolvedValue({ design_system: CREATED_DS, snapshot: SNAPSHOT })
  vi.mocked(api.extractDesignSystemBrand).mockResolvedValue({ design_system: CREATED_DS, snapshot: SNAPSHOT })
  vi.mocked(api.getDesignSystemTokens).mockResolvedValue({ ...SNAPSHOT, design_system_id: 'ds_swiss', name: 'Swiss Paper' })
  vi.mocked(protoApi.listDesignSystems).mockImplementation(async () => {
    // Like the daemon: once something was created, the list includes it.
    const created =
      vi.mocked(api.importDesignSystemDtcg).mock.calls.length + vi.mocked(api.extractDesignSystemBrand).mock.calls.length
    return created > 0 ? { items: [CREATED_DS, BASE_DS], total: 2 } : { items: [BASE_DS], total: 1 }
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setStudioLocale('zh-CN')
})

// ---- DesignLintPanel --------------------------------------------------------------------------

describe('DesignLintPanel', () => {
  it('auto-lints, draws the score ring and keeps advisory notes out of the gate', async () => {
    wrap(<DesignLintPanel prototypeId="proto_1" screen={SCREEN} />)
    const ring = await screen.findByTestId('lint-score-ring')
    expect(api.lintPrototypeScreen).toHaveBeenCalledWith('proto_1', 'scr_1')
    expect(ring).toHaveAttribute('data-score', '72')
    expect(ring).toHaveAttribute('aria-label', 'Lint score 72 out of 100')
    const arc = ring.querySelector('.v3-ring-arc') as SVGCircleElement
    expect(arc.getAttribute('pathLength')).toBe('100')
    expect(parseFloat(arc.style.strokeDashoffset)).toBe(28)

    const gate = screen.getByTestId('lint-gate-pill')
    expect(gate).toHaveTextContent('Fail')
    expect(gate).toHaveAttribute('data-passed', 'false')
    // Counters cover the deterministic gate only: the advisory "warn" is not counted.
    expect(screen.getByTestId('lint-count-error')).toHaveTextContent('1')
    expect(screen.getByTestId('lint-count-warn')).toHaveTextContent('1')
    expect(screen.getByTestId('lint-count-info')).toHaveTextContent('1')
    expect(screen.getByTestId('lint-scorecard')).toHaveTextContent('Composite 7.2 / 10 · rev 4')

    const gateSection = screen.getByTestId('lint-deterministic')
    const advisorySection = screen.getByTestId('lint-advisory')
    expect(gateSection).toHaveTextContent('Deterministic gate')
    expect(advisorySection).toHaveTextContent('Advisory notes')
    expect(advisorySection).toHaveTextContent('They never change the gate or the score.')
    const gateCards = within(gateSection).getAllByRole('listitem')
    expect(gateCards).toHaveLength(3)
    expect(gateCards.every((el) => el.getAttribute('data-channel') === 'deterministic')).toBe(true)
    const advisoryCards = within(advisorySection).getAllByRole('listitem')
    expect(advisoryCards).toHaveLength(1)
    expect(advisoryCards[0]).toHaveAttribute('data-channel', 'advisory')
    expect(advisoryCards[0]).toHaveTextContent('brand.tone')

    fireEvent.click(screen.getByTestId('lint-filter-antislop'))
    expect(within(gateSection).getAllByRole('listitem')).toHaveLength(1)
    expect(advisorySection).toHaveTextContent('No advisory notes.')
    fireEvent.click(screen.getByTestId('lint-filter-brand'))
    expect(gateSection).toHaveTextContent('No deterministic issues in this view.')
    expect(within(advisorySection).getAllByRole('listitem')).toHaveLength(1)

    fireEvent.click(screen.getByTestId('lint-run-btn'))
    await waitFor(() => expect(api.lintPrototypeScreen).toHaveBeenCalledTimes(2))
  })

  it('flashes the locator, previews an AutoFix and routes approval to the agent', async () => {
    const onHighlightSelector = vi.fn()
    const onApplyEdit = vi.fn()
    const onAskAgentFixIssue = vi.fn()
    wrap(
      <DesignLintPanel
        prototypeId="proto_1"
        screen={SCREEN}
        onHighlightSelector={onHighlightSelector}
        onApplyEdit={onApplyEdit}
        onAskAgentFixIssue={onAskAgentFixIssue}
      />,
    )
    fireEvent.click(await screen.findByTestId('lint-locate-det-a11y.missing_alt-01'))
    expect(onHighlightSelector).toHaveBeenCalledWith('img.hero')

    const id = 'det-antislop.purple_glow-02'
    expect(screen.queryByTestId(`lint-autofix-${id}`)).toBeNull()
    fireEvent.click(screen.getByTestId(`lint-autofix-toggle-${id}`))
    const sheet = screen.getByTestId(`lint-autofix-${id}`)
    expect(sheet).toHaveTextContent('Approve before apply')
    expect(sheet).toHaveTextContent('R1 · style only')
    expect(sheet).toHaveTextContent('Replace purple gradient/glow')
    expect(sheet).toHaveTextContent('− linear-gradient(#7c3aed, #db2777)')
    expect(sheet).toHaveTextContent('+ background: var(--ds-surface)')
    expect(onApplyEdit).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId(`lint-approve-${id}`))
    expect(onApplyEdit).toHaveBeenCalledWith(
      'Apply the approved Design Lint fix antislop.purple_glow at style: Replace purple gradient/glow with var(--ds-surface) and 1px solid var(--ds-line). Keep everything else unchanged.',
      false,
    )

    fireEvent.click(screen.getByTestId('lint-ask-agent-det-a11y.missing_alt-01'))
    expect(onAskAgentFixIssue).toHaveBeenCalledWith({
      axis: 'a11y',
      severity: 'error',
      selector: 'img.hero',
      message: 'a11y.missing_alt: a11y.missing_alt message',
      suggestion: undefined,
    })
  })

  it('re-lints a new revision and passes the gate', async () => {
    vi.mocked(api.lintPrototypeScreen)
      .mockResolvedValueOnce(REPORT)
      .mockResolvedValueOnce({ ...REPORT, revision: '5', composite_score: 9.5, passed: true, issues: [ISSUES[2]] })
    const { rerender, qc } = wrap(<DesignLintPanel prototypeId="proto_1" screen={SCREEN} />)
    expect(await screen.findByTestId('lint-score-ring')).toHaveAttribute('data-score', '72')
    rerender(
      <QueryClientProvider client={qc}>
        <DesignLintPanel prototypeId="proto_1" screen={{ ...SCREEN, revision: 5 }} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('lint-score-ring')).toHaveAttribute('data-score', '95'))
    expect(screen.getByTestId('lint-gate-pill')).toHaveTextContent('Pass')
    expect(api.lintPrototypeScreen).toHaveBeenCalledTimes(2)
  })
})

describe('PrototypeInspectorTabs → Lint tab', () => {
  it('shows the Lint tab only with a prototype id and mounts the panel on demand', async () => {
    const screenDto = {
      id: 'scr_1',
      prototype_id: 'proto_1',
      title: 'Landing',
      slug: 'landing',
      device_type: 'desktop',
      position: 0,
      x: 0,
      y: 0,
      w: 1440,
      h: 900,
      html: '<main></main>',
      tweaks_schema: [],
      states: [],
      revision: 4,
      created_at: '',
      updated_at: '',
    } as PrototypeScreenDTO
    const noop = vi.fn()
    const props = {
      screen: screenDto,
      annotations: [],
      revisions: [],
      engine: { isLive: false, label: 'Local Engine' },
      tweaksState: {},
      onApplyEdit: noop,
      onOpenAiSettings: noop,
      onRunCritique: noop,
      onTweakChange: noop,
      onSaveTweaks: noop,
      onDeleteAnnotation: noop,
      onSaveHtml: noop,
    }
    const { unmount } = wrap(<PrototypeInspectorTabs {...props} />)
    expect(screen.queryByTestId('proto-insp-lint')).toBeNull()
    unmount()

    wrap(<PrototypeInspectorTabs {...props} prototypeId="proto_1" />)
    expect(api.lintPrototypeScreen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('proto-insp-lint'))
    expect(await screen.findByTestId('design-lint-panel')).toBeInTheDocument()
    await waitFor(() => expect(api.lintPrototypeScreen).toHaveBeenCalledWith('proto_1', 'scr_1'))
  })
})

// ---- DtcgBrandModal ---------------------------------------------------------------------------

describe('DtcgBrandModal', () => {
  it('imports W3C DTCG tokens, previews the swatches and selects the new system at once', async () => {
    const onCreated = vi.fn()
    const { qc } = wrap(<DtcgBrandModal open onClose={vi.fn()} onCreated={onCreated} />)
    qc.setQueryData(protoApi.prototypeQueryKeys.designSystems, { items: [BASE_DS], total: 1 })

    const submit = screen.getByTestId('dtcg-submit')
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByTestId('dtcg-json-input'), { target: { value: '{ "color": ' } })
    expect(screen.getByText('Not valid JSON yet')).toBeInTheDocument()
    expect(submit).toBeDisabled()

    fireEvent.click(screen.getByTestId('dtcg-fill-sample'))
    expect((screen.getByTestId('dtcg-json-input') as HTMLTextAreaElement).value).toContain('"$value": "#B55233"')
    fireEvent.change(screen.getByTestId('dtcg-name-input'), { target: { value: 'Atelier Paper' } })
    expect(submit).not.toBeDisabled()
    fireEvent.click(submit)

    await waitFor(() =>
      expect(api.importDesignSystemDtcg).toHaveBeenCalledWith({ name: 'Atelier Paper', tokens_json: DTCG_SAMPLE }),
    )
    const strip = await screen.findByTestId('dtcg-swatch-strip')
    expect(within(strip).getAllByRole('listitem').map((el) => el.dataset.testid)).toEqual(
      ['bg', 'surface', 'ink', 'primary', 'line'].map((k) => `dtcg-swatch-${k}`),
    )
    expect(screen.getByTestId('dtcg-swatch-primary')).toHaveTextContent('#B55233')
    expect(screen.getByTestId('dtcg-created')).toHaveTextContent('SHA-256 · 9f2c1d0b7a6e')
    expect(onCreated).toHaveBeenCalledWith(CREATED_DS)
    const list = qc.getQueryData<{ items: DesignSystemDTO[] }>(protoApi.prototypeQueryKeys.designSystems)
    expect(list?.items.map((d) => d.id)).toEqual(['ds_atelier', 'ds_swiss'])
    expect(useUIStore.getState().toasts.some((t) => t.title === 'Created Atelier Paper')).toBe(true)
  })

  it('extracts a BrandKit from pasted HTML', async () => {
    wrap(<DtcgBrandModal open onClose={vi.fn()} onCreated={vi.fn()} />)
    fireEvent.click(screen.getByTestId('dtcg-mode-extract'))
    const submit = screen.getByTestId('dtcg-submit')
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByTestId('dtcg-html-input'), {
      target: { value: '<html><style>:root{--brand:#B55233}</style><body>Atelier</body></html>' },
    })
    fireEvent.click(submit)
    await waitFor(() =>
      expect(api.extractDesignSystemBrand).toHaveBeenCalledWith({
        name: undefined,
        url: undefined,
        html: '<html><style>:root{--brand:#B55233}</style><body>Atelier</body></html>',
      }),
    )
    expect(await screen.findByTestId('dtcg-created')).toHaveTextContent('Atelier Paper')
    expect(api.importDesignSystemDtcg).not.toHaveBeenCalled()
  })
})

describe('DesignSystemStudio V3 additions', () => {
  it('exports tokens.json with its checksum and opens the DTCG / BrandKit modal', async () => {
    wrap(<DesignSystemStudio />)
    await screen.findByTestId('ds-specimen-preview')
    fireEvent.click(screen.getByTestId('ds-code-tab-dtcg'))
    expect(await screen.findByTestId('ds-dtcg-pane')).toBeInTheDocument()
    expect(api.getDesignSystemTokens).toHaveBeenCalledWith('ds_swiss', expect.anything())
    expect(screen.getByTestId('ds-dtcg-sha')).toHaveTextContent('SHA-256 · 9f2c1d0b7a6e')
    expect(screen.getByTestId('ds-dtcg-json')).toHaveTextContent('"$value": "#F6F2EA"')
    fireEvent.click(screen.getByTestId('ds-copy-dtcg'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith(expect.stringContaining('"$type": "color"')))

    fireEvent.click(screen.getByTestId('ds-open-dtcg-btn'))
    expect(await screen.findByTestId('dtcg-brand-modal')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('dtcg-fill-sample'))
    fireEvent.click(screen.getByTestId('dtcg-submit'))
    await screen.findByTestId('dtcg-created')
    // The new system is selected straight away: its specimen renders before any refetch lands.
    fireEvent.click(screen.getByTestId('ds-tab-look'))
    await waitFor(() => expect(screen.getByTestId('ds-specimen-preview')).toHaveTextContent('Atelier Paper'))
  })
})

// ---- Pure helpers -----------------------------------------------------------------------------

describe('designLintModel & dtcgSample', () => {
  it('normalises the 0-10 composite to the 0-100 ring', () => {
    expect([0, 6, 7.2, 8.6, 10, 86, 120, -3, Number.NaN].map(normalizeLintScore)).toEqual([0, 60, 72, 86, 100, 86, 100, 0, 0])
  })

  it('splits channels, counts severities and lists extra categories', () => {
    const { deterministic, advisory } = splitLintChannels(ISSUES)
    expect(deterministic).toHaveLength(3)
    expect(advisory).toHaveLength(1)
    expect(countLintSeverities(deterministic)).toEqual({ error: 1, warn: 1, info: 1 })
    const withSafezone = [...ISSUES, issue({ issue_id: 'x', rule_id: 'platform.safe_zone', category: 'safezone' })]
    expect(lintCategoryOptions(withSafezone).map((o) => `${o.value}:${o.count}`)).toEqual([
      'all:5',
      'a11y:1',
      'antislop:1',
      'typography:1',
      'layout:0',
      'brand:1',
      'states:0',
      'safezone:1',
    ])
    expect(lintIssueToCritique(ISSUES[1])).toMatchObject({ axis: 'antislop', selector: 'style', suggestion: expect.stringContaining('Replace') })
  })

  it('parses JSON drafts and orders swatches semantically', () => {
    expect(parseJsonDraft('')).toEqual({ ok: false })
    expect(parseJsonDraft('{')).toEqual({ ok: false })
    expect(parseJsonDraft('{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
    expect(designSystemSwatches(makeDS('d', 'D', { zeta: '#000000', primary: '#111111', bg: '#222222' })).map((s) => s.key)).toEqual([
      'bg',
      'primary',
      'zeta',
    ])
  })
})
