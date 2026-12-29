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
import { DesignSystemStudio } from './DesignSystemStudio'
import { DtcgBrandModal } from './DtcgBrandModal'
import { DTCG_SAMPLE, designSystemSwatches, parseJsonDraft } from './dtcgSample'

vi.mock('../../api/endpoints/v3Interop', async () => {
  const actual = await vi.importActual<typeof api>('../../api/endpoints/v3Interop')
  return {
    ...actual,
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

describe('dtcgSample', () => {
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
