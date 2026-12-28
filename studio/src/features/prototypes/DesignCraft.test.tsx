import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as protoApi from '../../api/endpoints/prototypes'
import { prototypeQueryKeys, type DesignSystemDTO, type PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import * as api from '../../api/endpoints/v3Interop'
import type { DesignLintIssueDTO, DesignLintReportDTO } from '../../api/endpoints/v3Interop'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { DesignLintPanel } from './DesignLintPanel'
import { DesignSpecimenBoard } from './DesignSpecimenBoard'
import { DesignSystemStudio } from './DesignSystemStudio'
import { DtcgBrandModal } from './DtcgBrandModal'
import { DtcgTokensPane } from './DtcgTokensPane'
import { PrototypeInspectorTabs } from './PrototypeInspectorTabs'
import { gaugeAngle, gaugePoint, groupLintBySeverity, lintCategoryChips } from './designLintModel'
import { contrastPairs, primaryFamily, specimenColors, specimenRadii, systemMetaLabels } from './designSpecimenModel'

/** The elevation pass on /prototypes: the lint instrument, the design-system specimen board and live DTCG / BrandKit feedback. */

vi.mock('../../api/endpoints/v3Interop', async () => {
  const actual = await vi.importActual<typeof api>('../../api/endpoints/v3Interop')
  return { ...actual, lintPrototypeScreen: vi.fn(), getDesignSystemTokens: vi.fn(), importDesignSystemDtcg: vi.fn() }
})

vi.mock('../../api/endpoints/prototypes', async () => {
  const actual = await vi.importActual<typeof protoApi>('../../api/endpoints/prototypes')
  return { ...actual, listDesignSystems: vi.fn(), updateDesignSystem: vi.fn() }
})

const issue = (partial: Partial<DesignLintIssueDTO> & Pick<DesignLintIssueDTO, 'issue_id' | 'rule_id'>): DesignLintIssueDTO => ({
  severity: 'warn',
  category: 'layout',
  channel: 'deterministic',
  locator: 'body',
  message: `${partial.rule_id} message`,
  ...partial,
})

// Source order puts the warning first, so the test proves that blocking errors are moved to the top.
const ISSUES: DesignLintIssueDTO[] = [
  issue({
    issue_id: 'w1',
    rule_id: 'brand.off_palette_hex',
    category: 'brand',
    locator: 'style',
    autofix: {
      supported: true,
      risk_level: 'R1',
      summary: 'Use the nearest token',
      patch_preview: { old_text: '#7C3AED', new_text: 'color: var(--ds-accent); border-color: var(--ds-unknown)' },
    },
  }),
  issue({ issue_id: 'e1', rule_id: 'a11y.missing_alt', severity: 'error', category: 'a11y', locator: 'img' }),
]
const REPORT: DesignLintReportDTO = {
  schema: 'yeisme.design-lint.v1',
  domain: 'weft.prototype',
  target_id: 'scr_1',
  revision: '1',
  deterministic: true,
  composite_score: 8,
  passed: false,
  issues: ISSUES,
}

const DS: DesignSystemDTO = {
  id: 'ds_1',
  slug: 'atelier',
  name: 'Atelier Paper',
  category: 'dtcg',
  summary: 'Linen and terracotta',
  source_kind: 'import',
  design_md: '# Atelier',
  tokens_css: ':root {}',
  tokens: {
    color_mode: 'light',
    colors: { zeta: '#010203', bg: '#F6F2EA', surface: '#FFFDF8', ink: '#231F1B', ink_muted: '#B8B0A5', primary: '#B55233', primary_fg: '#FFFFFF', accent: '#A8482A' },
    typography: { display_font: '"Iowan Old Style", Georgia, serif', body_font: 'Inter, sans-serif' },
    shape: { radius_sm: '8px', radius_md: '14px', radius_pill: '9999px' },
    spacing: { density: 'comfortable' },
  },
  is_default: false,
  revision: 1,
  created_at: '',
  updated_at: '',
}

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
}
function wrap(ui: ReactNode, qc = client()) {
  return { qc, ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>) }
}

beforeEach(() => {
  vi.clearAllMocks()
  setStudioLocale('en')
  useUIStore.getState().clearToasts()
  vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  vi.mocked(api.lintPrototypeScreen).mockResolvedValue(REPORT)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setStudioLocale('zh-CN')
})

describe('Design Lint instrument', () => {
  const SCREEN = { id: 'scr_1', revision: 1, title: 'Landing' }

  it('spotlights blocking errors first and collapses clean categories into one quiet line', async () => {
    wrap(<DesignLintPanel prototypeId="p1" screen={SCREEN} />)
    const gate = await screen.findByTestId('lint-deterministic')
    expect(within(gate).getAllByRole('listitem').map((el) => el.dataset.testid)).toEqual(['lint-issue-e1', 'lint-issue-w1'])
    expect(screen.getByTestId('lint-group-error')).toHaveTextContent('Blocking')
    expect(screen.getByTestId('lint-issue-e1')).toHaveAttribute('data-spotlight', 'true')
    expect(screen.getByTestId('lint-issue-w1')).not.toHaveAttribute('data-spotlight')

    expect(screen.getByTestId('lint-clean-categories')).toHaveTextContent('Clean: Anti-slop, Typography, Layout, States')
    expect(screen.queryByTestId('lint-filter-layout')).toBeNull()
    expect(screen.getByTestId('lint-filter-brand')).toHaveTextContent('1')
    // A severity with no finding is marked, so the readout can stay quiet.
    expect(screen.getByTestId('lint-count-info')).toHaveAttribute('data-zero', 'true')
    expect(screen.getByTestId('lint-count-error')).toHaveAttribute('data-zero', 'false')
    // The rule is printed beside the verdict: 80 is over the floor, but one error still fails the gate.
    expect(screen.getByTestId('lint-scorecard')).toHaveTextContent('Passes with zero errors and a score of 60 or more.')
    expect(screen.getByTestId('lint-gate-pill')).toHaveTextContent('Fail')
  })

  it('confirms a locator jump and shows patch colours, resolving --ds-* tokens from the cached system', async () => {
    const qc = client()
    qc.setQueryData(prototypeQueryKeys.prototype('p1'), { id: 'p1', design_system_id: 'ds_1' })
    qc.setQueryData(prototypeQueryKeys.designSystems, { items: [DS], total: 1 })
    const onHighlightSelector = vi.fn()
    wrap(<DesignLintPanel prototypeId="p1" screen={SCREEN} onHighlightSelector={onHighlightSelector} />, qc)
    fireEvent.click(await screen.findByTestId('lint-locate-w1'))
    expect(onHighlightSelector).toHaveBeenCalledWith('style')
    expect(within(screen.getByTestId('lint-issue-w1')).getByRole('status')).toHaveTextContent('Sent to the preview')

    fireEvent.click(screen.getByTestId('lint-autofix-toggle-w1'))
    const sheet = screen.getByTestId('lint-autofix-w1')
    expect(sheet).toHaveTextContent('--ds-accent · #A8482A')
    // An unknown token keeps its name and gets no invented colour.
    expect(sheet).toHaveTextContent('--ds-unknown')
    expect(sheet).not.toHaveTextContent('--ds-unknown ·')
    const swatches = [...sheet.querySelectorAll<HTMLElement>('.v3-swatch')]
    expect(swatches.map((el) => Boolean(el.style.backgroundColor))).toEqual([true, true, false])
  })
})

describe('Prototype inspector tabs', () => {
  it('keeps the Tweaks and Pins counts inside their labels', () => {
    const noop = vi.fn()
    const dto = { id: 'scr_1', prototype_id: 'p1', title: 'L', html: '', tweaks_schema: [{ key: 'a' }, { key: 'b' }], states: [], revision: 1 }
    wrap(
      <PrototypeInspectorTabs
        prototypeId="p1"
        screen={dto as unknown as PrototypeScreenDTO}
        annotations={[{ id: 'n1', status: 'open' }, { id: 'n2', status: 'resolved' }] as never}
        revisions={[]}
        engine={{ isLive: false, label: 'Local' }}
        tweaksState={{}}
        onApplyEdit={noop}
        onOpenAiSettings={noop}
        onRunCritique={noop}
        onTweakChange={noop}
        onSaveTweaks={noop}
        onDeleteAnnotation={noop}
        onSaveHtml={noop}
      />,
    )
    expect(screen.getByTestId('proto-insp-tweaks').querySelector('sup')).toHaveTextContent('2')
    // Resolved pins are not counted.
    expect(screen.getByTestId('proto-insp-pins').querySelector('sup')).toHaveTextContent('1')
  })
})

describe('Design system specimen board', () => {
  it('prints the palette as copyable chips and grades the four text pairs', async () => {
    wrap(<DesignSpecimenBoard ds={DS} />)
    const board = screen.getByTestId('ds-specimen-preview')
    expect(board).toHaveTextContent('Iowan Old Style')
    expect(within(board).getAllByTestId(/^ds-chip-/).map((el) => el.dataset.testid?.replace('ds-chip-', ''))).toEqual([
      'bg',
      'surface',
      'ink',
      'ink_muted',
      'primary',
      'primary_fg',
      'accent',
      'zeta',
    ])
    expect(screen.getByTestId('ds-contrast-pairInkGround')).toHaveAttribute('data-grade', 'AAA')
    expect(screen.getByTestId('ds-contrast-pairMuted')).toHaveTextContent('Fails')
    fireEvent.click(within(screen.getByTestId('ds-chip-primary')).getByRole('button'))
    await waitFor(() => expect(host.copyText).toHaveBeenCalledWith('#B55233'))
  })
})

describe('Design system studio selection and drafts', () => {
  const NIGHT: DesignSystemDTO = { ...DS, id: 'ds_2', slug: 'night', name: 'Nocturne', design_md: '# Nocturne', tokens_css: ':root { --n: 1 }' }
  const editor = () => screen.getByLabelText('DESIGN.md') as HTMLTextAreaElement

  beforeEach(() => {
    vi.mocked(protoApi.listDesignSystems).mockResolvedValue({ items: [DS, NIGHT], total: 2 })
    vi.mocked(protoApi.updateDesignSystem).mockResolvedValue(NIGHT)
  })

  it('keeps a pick made the instant the list appears, and swaps board and editor together', async () => {
    wrap(<DesignSystemStudio />)
    fireEvent.click(await screen.findByTestId('ds-card-night'))
    expect(screen.getByTestId('ds-specimen-preview')).toHaveTextContent('Nocturne')
    // Same tick: no window in which one system's text stands under another's name.
    fireEvent.click(screen.getByTestId('ds-tab-md'))
    expect(editor().value).toBe('# Nocturne')
    // A deferred sync used to put the first system back here.
    await new Promise((r) => window.setTimeout(r, 30))
    expect(screen.getByTestId('ds-card-night')).toHaveAttribute('aria-pressed', 'true')
    expect(editor().value).toBe('# Nocturne')
  })

  it('files a draft under the system it was typed for', async () => {
    wrap(<DesignSystemStudio />)
    await screen.findByTestId('ds-card-atelier')
    fireEvent.click(screen.getByTestId('ds-tab-md'))
    fireEvent.change(editor(), { target: { value: '# Atelier, edited' } })
    fireEvent.click(screen.getByTestId('ds-card-night'))
    expect(editor().value).toBe('# Nocturne')
    expect(screen.queryByTestId('ds-save')).toBeNull()
    fireEvent.change(editor(), { target: { value: '# Nocturne, edited' } })
    fireEvent.click(screen.getByTestId('ds-save'))
    await waitFor(() => expect(protoApi.updateDesignSystem).toHaveBeenCalledWith('ds_2', { design_md: '# Nocturne, edited', tokens_css: ':root { --n: 1 }' }))
    fireEvent.click(screen.getByTestId('ds-card-atelier'))
    expect(editor().value).toBe('# Atelier, edited')
  })
})

describe('DTCG / BrandKit live feedback', () => {
  it('reads out tokens while typing and the colours of pasted HTML', () => {
    wrap(<DtcgBrandModal open onClose={vi.fn()} onCreated={vi.fn()} />)
    expect(screen.queryByTestId('dtcg-live-parse')).toBeNull()
    fireEvent.change(screen.getByTestId('dtcg-json-input'), {
      target: { value: '{"color":{"$type":"color","a":{"$value":"#112233"},"b":{"$value":"{color.a}"}},"r":{"$type":"dimension","$value":"8px"}}' },
    })
    const live = screen.getByTestId('dtcg-live-parse')
    expect(live).toHaveTextContent('Tokens 3 · colours 2')
    expect(live).toHaveTextContent('color 2')
    expect(live).toHaveTextContent('dimension 1')

    fireEvent.click(screen.getByTestId('dtcg-mode-extract'))
    expect(screen.getByTestId('dtcg-html-sniff')).toHaveTextContent('Paste HTML or CSS')
    fireEvent.change(screen.getByTestId('dtcg-html-input'), { target: { value: '<style>a{color:#b55233}b{color:#B55233}i{color:#fff}</style>' } })
    expect(screen.getByTestId('dtcg-html-sniff')).toHaveTextContent('Colours found in the HTML · 2')
  })

  it('summarises the export by $type above the JSON', async () => {
    vi.mocked(api.getDesignSystemTokens).mockResolvedValue({
      schema: 's',
      source_app: 'weft',
      slug: 'atelier',
      name: 'Atelier Paper',
      version: '1',
      sha256: 'abc',
      theme_axes: { mode: 'light', density: 'comfortable' },
      tokens: { color: { bg: { $type: 'color', $value: '#F6F2EA' }, ink: { $type: 'color', $value: '#231F1B' } } },
    })
    wrap(<DtcgTokensPane designSystemId="ds_1" revision={1} />)
    const summary = await screen.findByTestId('ds-dtcg-summary')
    expect(summary).toHaveTextContent('Tokens · 2')
    expect(summary).toHaveTextContent('color 2')
  })
})

describe('lint gauge & specimen models', () => {
  it('maps a score onto the 270° dial', () => {
    expect([0, 50, 100, 140, -5].map(gaugeAngle)).toEqual([-135, 0, 135, 135, -135])
    expect(gaugePoint(50, 40)).toEqual({ x: 50, y: 10 })
  })

  it('groups by severity and never hides the active category', () => {
    expect(groupLintBySeverity(ISSUES).map((g) => g.severity)).toEqual(['error', 'warn'])
    const { chips, clean } = lintCategoryChips(ISSUES, 'states')
    expect(chips.map((c) => c.value)).toEqual(['all', 'a11y', 'brand', 'states'])
    expect(clean).toEqual(['antislop', 'typography', 'layout'])
  })

  it('derives contrast pairs, families, colour order and radii from the tokens', () => {
    expect(contrastPairs(DS).map((p) => p.key)).toEqual(['spec.pairInkGround', 'spec.pairInkSurface', 'spec.pairMuted', 'spec.pairPrimary'])
    expect(contrastPairs({ tokens: { ...DS.tokens, colors: { bg: 'red', ink: '#000' } } })).toEqual([])
    expect(primaryFamily('"Iowan Old Style", Georgia')).toBe('Iowan Old Style')
    expect(primaryFamily(undefined)).toBe('')
    const raw = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${Object.values(params).join()}` : key)
    expect(systemMetaLabels(DS, raw)).toEqual(['spec.modeLight', 'spec.densityComfortable'])
    // A value the contract does not name is passed through instead of being mislabelled.
    expect(systemMetaLabels({ tokens: { ...DS.tokens, color_mode: 'sepia', spacing: {} } }, raw)).toEqual(['spec.mode:sepia'])
    expect(specimenColors(DS).map((c) => c.key).slice(-1)).toEqual(['zeta'])
    expect(specimenRadii(DS)).toEqual([
      ['sm', '8px'],
      ['md', '14px'],
    ])
  })
})
