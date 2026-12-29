import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as protoApi from '../../api/endpoints/prototypes'
import type { DesignSystemDTO } from '../../api/endpoints/prototypes'
import * as api from '../../api/endpoints/v3Interop'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { DesignSpecimenBoard } from './DesignSpecimenBoard'
import { DesignSystemStudio } from './DesignSystemStudio'
import { DtcgBrandModal } from './DtcgBrandModal'
import { DtcgTokensPane } from './DtcgTokensPane'
import { contrastPairs, primaryFamily, specimenColors, specimenRadii, systemMetaLabels } from './designSpecimenModel'

/** The specimen of a design system, and what one sees while tokens or a brand are brought in. */

vi.mock('../../api/endpoints/v3Interop', async () => {
  const actual = await vi.importActual<typeof api>('../../api/endpoints/v3Interop')
  return { ...actual, getDesignSystemTokens: vi.fn(), importDesignSystemDtcg: vi.fn() }
})

vi.mock('../../api/endpoints/prototypes', async () => {
  const actual = await vi.importActual<typeof protoApi>('../../api/endpoints/prototypes')
  return { ...actual, listDesignSystems: vi.fn(), updateDesignSystem: vi.fn() }
})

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
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setStudioLocale('zh-CN')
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

describe('what a specimen is made of', () => {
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
