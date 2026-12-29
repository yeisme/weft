import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as aiApi from '../../api/endpoints/ai'
import * as protoApi from '../../api/endpoints/prototypes'
import * as interopApi from '../../api/endpoints/v3Interop'
import { PrototypesRail } from '../../app/rail/PrototypesRail'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { PrototypeWorkbenchPage } from './PrototypeWorkbenchPage'
import { screenName, screenOf, screenTree } from './screens'
import { versionWords } from './versionWords'

vi.mock('../../api/endpoints/ai', async () => ({ ...(await vi.importActual<typeof aiApi>('../../api/endpoints/ai')), listProviders: vi.fn() }))
vi.mock('../../api/endpoints/v3Interop', async () => ({ ...(await vi.importActual<typeof interopApi>('../../api/endpoints/v3Interop')), lintPrototypeScreen: vi.fn() }))
vi.mock('../../api/endpoints/prototypes', async () => {
  const actual = await vi.importActual<typeof protoApi>('../../api/endpoints/prototypes')
  const asked = [
    'listPrototypes', 'listDesignSystems', 'getPrototype', 'updatePrototype', 'issueScreenPreviewCap', 'listPrototypeAnnotations', 'createPrototypeAnnotation', 'deletePrototypeAnnotation', 'listScreenRevisions', 'getScreenRevisionDiff',
    'restorePrototypeRevision', 'reportScreenObservation', 'editPrototypeScreen', 'updatePrototypeScreen', 'autoFixPrototypeScreen', 'createPrototypeScreen', 'deletePrototypeScreen', 'generateScreenVariants', 'promoteScreenVariant', 'exportPrototypeHandoff',
  ]
  return { ...actual, ...Object.fromEntries(asked.map((name) => [name, vi.fn()])) }
})

const day = '2026-12-14T00:00:00Z'
const HTML = '<!doctype html><html><head><style>.a{font-size:11px}</style></head><body><h1>Pricing</h1></body></html>'
const SYSTEM: protoApi.DesignSystemDTO = {
  id: 'ds_swiss', slug: 'swiss-paper', name: 'Swiss Paper', category: 'editorial', summary: '', source_kind: 'builtin', design_md: '', tokens_css: ':root{}', is_default: true, revision: 1, created_at: day, updated_at: day,
  tokens: { color_mode: 'light', colors: { bg: '#FBF9F5', ink: '#141413', accent: '#A8482A' }, typography: { body_font: 'Inter, sans-serif' }, shape: { radius_md: '12px' }, spacing: {} },
}
const DARK = { ...SYSTEM, id: 'ds_dark', slug: 'dark', name: 'Darkroom', is_default: false }
const page = (over: Partial<protoApi.PrototypeScreenDTO>): protoApi.PrototypeScreenDTO => ({
  id: 'scr_1', prototype_id: 'prt_1', title: 'Overview', slug: 'overview', device_type: 'desktop', position: 0, x: 0, y: 0, w: 1280, h: 800, html: HTML, states: ['default'], revision: 3, created_at: day, updated_at: day,
  tweaks_schema: [{ key: 'radius', label: 'Corner Radius', kind: 'range', css_var: '--ds-radius-md', default: 12, min: 0, max: 24, unit: 'px' }], ...over,
})
const SCREENS = [page({}), page({ id: 'scr_2', title: 'Checkout', slug: 'checkout', revision: 1 }), page({ id: 'scr_3', title: 'Overview · EXPLORE 1', slug: 'overview-explore-1', parent_screen_id: 'scr_1', variant_kind: 'explore', revision: 1 })]
const PROTO: protoApi.PrototypeDTO = {
  id: 'prt_1', slug: 'pricing', title: 'Pricing Flow', summary: '', artifact_kind: 'prototype', device_type: 'desktop', design_system_id: 'ds_swiss', project_id: 'prj_1', entry_screen_id: 'scr_1', linked_asset_ids: [], linked_pattern_ids: [], flow: [],
  tweaks_state: { radius: 12 }, agent_id: 'weft', tags: [], active_revision: 3, screens: SCREENS, created_at: day, updated_at: day,
}
const NOTE: protoApi.PrototypeAnnotationDTO = { id: 'ann_1', prototype_id: 'prt_1', screen_id: 'scr_1', selector: 'h1', element_label: 'Pricing', x_pct: 10, y_pct: 10, author: 'me', body: 'Shorter, please', status: 'queued', created_at: day, updated_at: day }
const VERSIONS: protoApi.PrototypeRevisionDTO[] = [
  { id: 'rev_3', prototype_id: 'prt_1', screen_id: 'scr_1', revision_no: 3, html_blob_sha256: 'c', diff_summary: 'Auto-fixed 2 issue(s): x; y', created_at: day },
  { id: 'rev_2', prototype_id: 'prt_1', screen_id: 'scr_1', revision_no: 2, html_blob_sha256: 'b', diff_summary: 'Add a form', created_at: day },
  { id: 'rev_1', prototype_id: 'prt_1', screen_id: 'scr_1', revision_no: 1, html_blob_sha256: 'a', diff_summary: 'Initial starter screen', created_at: day },
]
const REPORT: interopApi.DesignLintReportDTO = {
  schema: 'yeisme.design-lint.v1', domain: 'weft.prototype', target_id: 'scr_1', revision: '3', deterministic: true, composite_score: 9.5, passed: true,
  issues: [{ issue_id: 'w1', rule_id: 'typography.tiny_body_text', severity: 'warn', category: 'typography', channel: 'deterministic', locator: 'style', message: 'Found font-size 11px (< 12px readability floor).', evidence: { font_size_px: 11 } }],
}

function Where() { const { pathname, search } = useLocation(); return <output data-testid="where">{pathname + search}</output> }
const where = () => screen.getByTestId('where').textContent

function open(at = '/prototypes/prt_1', { rail = false, width = 1200 } = {}) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const w = this.getAttribute('data-testid') === 'prototype-workbench' ? width : 0
    return { width: w, height: 0, top: 0, left: 0, right: w, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[at]}>
      <Where />{rail && <PrototypesRail />}
      <Routes><Route path="/prototypes/:id" element={<PrototypeWorkbenchPage />} /><Route path="*" element={null} /></Routes>
    </MemoryRouter></QueryClientProvider>,
  )
}
const frame = () => screen.findByTestId<HTMLIFrameElement>('proto-sandbox-iframe')
const say = async (data: Record<string, unknown>) => {
  const { contentWindow } = await frame()
  act(() => { window.dispatchEvent(new MessageEvent('message', { source: contentWindow, data: { nonce: 'word', ...data } })) })
}
const looksLike = (over: Partial<protoApi.ScreenObservationDTO> = {}) => ({ type: 'weft:proto:observation', observation: { viewport_width: 1024, viewport_height: 800, scroll_width: 1024, scroll_height: 900, horizontal_overflow: false, interactive_count: 2, ...over } })
const press = (id: string) => fireEvent.click(screen.getByTestId(id))
const write = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } })

beforeEach(() => {
  vi.clearAllMocks()
  setStudioLocale('en')
  useUIStore.setState({ zenMode: false, daemonReadonly: false, floatingComposerOpen: false, agentContextPrompt: null })
  useUIStore.getState().clearToasts()
  vi.mocked(aiApi.listProviders).mockResolvedValue({ items: [] })
  vi.mocked(interopApi.lintPrototypeScreen).mockResolvedValue(REPORT)
  vi.mocked(protoApi.listDesignSystems).mockResolvedValue({ items: [SYSTEM, DARK], total: 2 })
  vi.mocked(protoApi.listPrototypes).mockResolvedValue({ items: [PROTO], total: 1 })
  vi.mocked(protoApi.getPrototype).mockResolvedValue(PROTO)
  vi.mocked(protoApi.updatePrototype).mockResolvedValue(PROTO)
  vi.mocked(protoApi.issueScreenPreviewCap).mockImplementation(async (_, id) => ({ url: `/api/v1/prototype-preview/${id}`, bridge_nonce: 'word', expires_at: day, stripped_external_scripts: 0, compat_css_active: true }))
  vi.mocked(protoApi.listPrototypeAnnotations).mockResolvedValue({ items: [NOTE], total: 1 })
  vi.mocked(protoApi.listScreenRevisions).mockResolvedValue({ items: VERSIONS, total: 3 })
  vi.mocked(protoApi.editPrototypeScreen).mockResolvedValue({ screen: SCREENS[0], resolved_annotations: 0, mode: 'offline_surgical' })
  vi.mocked(protoApi.updatePrototypeScreen).mockResolvedValue(SCREENS[0])
  vi.mocked(protoApi.autoFixPrototypeScreen).mockResolvedValue({ applied_fixes: ['viewport'] } as unknown as protoApi.ScreenAutoFixResponse)
  vi.mocked(protoApi.exportPrototypeHandoff).mockResolvedValue({ prototype_id: 'prt_1', title: 'Pricing Flow', files: { 'flow.json': '[]', 'screens/01-overview.html': HTML, 'DESIGN.md': '# Swiss', 'PROTOTYPE.md': '# Read me' } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); setStudioLocale('zh-CN') })

describe('the bench', () => {
  it('runs the screen in a sandbox of its own and says how large it is once that is known', async () => {
    open()
    expect((await frame()).getAttribute('sandbox')).toBe('allow-scripts')
    expect((await frame()).getAttribute('src')).toBe('/api/v1/prototype-preview/scr_1')
    await say(looksLike({ viewport_width: 0, viewport_height: 0 }))
    expect(screen.queryByTestId('proto-live-dims')).toBeNull()
    expect(protoApi.reportScreenObservation).not.toHaveBeenCalled()
    await say(looksLike())
    expect(screen.getByTestId('proto-live-dims')).toHaveTextContent('1024 × 800')
    await say(looksLike())
    expect(protoApi.reportScreenObservation).toHaveBeenCalledTimes(1)
    // Whoever does not know the word of this visit is not heard.
    await say({ ...looksLike({ viewport_width: 5 }), nonce: 'other' })
    expect(screen.getByTestId('proto-live-dims')).toHaveTextContent('1024 × 800')
  })

  it('has its screens in the side bar, and the address says which one is open', async () => {
    open(undefined, { rail: true })
    const side = within(await screen.findByTestId('proto-rail-screens'))
    expect(side.getAllByRole('button').map((b) => b.textContent)).toEqual(['Overview', 'Version 1', 'Checkout', 'New screen…'])
    expect(side.getByTestId('proto-screen-item-overview')).toHaveAttribute('aria-current', 'page')
    press('proto-screen-item-checkout')
    expect(where()).toBe('/prototypes/prt_1?screen=scr_2')
    await waitFor(async () => expect((await frame()).getAttribute('src')).toBe('/api/v1/prototype-preview/scr_2'))
    // A button in the prototype leads to another screen in the same way.
    await say({ type: 'weft:proto:navigate', targetSlug: 'overview' })
    expect(where()).toBe('/prototypes/prt_1?screen=scr_1')
  })

  it('makes, names and deletes screens, and asks before one is gone', async () => {
    vi.mocked(protoApi.createPrototypeScreen).mockResolvedValue(page({ id: 'scr_9', title: 'Done', slug: 'done' }))
    vi.mocked(protoApi.deletePrototypeScreen).mockResolvedValue({ deleted: true })
    open(undefined, { rail: true })
    press((await screen.findByTestId('proto-rail-new-screen')).dataset.testid!)
    write('proto-name-input', 'Done')
    press('proto-name-save-btn')
    await waitFor(() => expect(protoApi.createPrototypeScreen).toHaveBeenCalledWith('prt_1', { title: 'Done', device_type: 'desktop' }))
    await waitFor(() => expect(where()).toBe('/prototypes/prt_1?screen=scr_9'))

    fireEvent.contextMenu(screen.getByTestId('proto-screen-item-checkout'))
    press('context-menu-item-delete')
    expect(protoApi.deletePrototypeScreen).not.toHaveBeenCalled()
    press('proto-screen-delete-yes')
    await waitFor(() => expect(protoApi.deletePrototypeScreen).toHaveBeenCalledWith('prt_1', 'scr_2'))

    fireEvent.contextMenu(screen.getByTestId('proto-screen-item-checkout'))
    press('context-menu-item-rename')
    write('proto-name-input', 'Pay')
    press('proto-name-save-btn')
    await waitFor(() => expect(protoApi.updatePrototypeScreen).toHaveBeenCalledWith('prt_1', 'scr_2', { title: 'Pay' }))
  })

  it('changes the screen by words or with a ready-made part, and keeps the words when that fails', async () => {
    open()
    await frame()
    vi.mocked(protoApi.editPrototypeScreen).mockRejectedValueOnce(new Error('no'))
    write('proto-iterate-input', 'Make it calmer')
    press('proto-apply-edit-btn')
    await waitFor(() => expect(useUIStore.getState().toasts).toHaveLength(1))
    expect(screen.getByTestId('proto-iterate-input')).toHaveValue('Make it calmer')
    press('proto-insp-tweaks'); press('proto-insp-agent')
    expect(screen.getByTestId('proto-iterate-input')).toHaveValue('Make it calmer')
    press('proto-apply-edit-btn')
    await waitFor(() => expect(screen.getByTestId('proto-iterate-input')).toHaveValue(''))
    expect(protoApi.editPrototypeScreen).toHaveBeenLastCalledWith('prt_1', 'scr_1', { prompt: 'Make it calmer', apply_queued_pins: false, locale: 'en' })

    press('proto-block-kpi')
    await waitFor(() => expect(protoApi.editPrototypeScreen).toHaveBeenLastCalledWith('prt_1', 'scr_1', expect.objectContaining({ prompt: 'Insert KPI metrics grid', apply_queued_pins: false })))
    await waitFor(() => expect(screen.getByTestId('proto-resolve-pins-btn')).toBeEnabled())
    press('proto-resolve-pins-btn')
    await waitFor(() => expect(protoApi.editPrototypeScreen).toHaveBeenLastCalledWith('prt_1', 'scr_1', expect.objectContaining({ apply_queued_pins: true })))
  })

  it('says who makes the changes, and offers three ways to vary a screen only where there is a model', async () => {
    open()
    await frame()
    expect(screen.getByTestId('proto-engine-banner')).toHaveTextContent('There is no model yet')
    expect(screen.queryByTestId('proto-variant-btn-reimagine')).toBeNull()
    expect(screen.getByTestId('proto-variant-btn-explore')).toBeTruthy()
    cleanup()
    vi.mocked(aiApi.listProviders).mockResolvedValue({ items: [{ id: 'p', name: 'OpenAI', kind: 'openai', default_model: 'gpt-4.1', enabled: true, is_default: true, has_api_key: true, created_at: day, updated_at: day }] })
    vi.mocked(protoApi.generateScreenVariants).mockResolvedValue({ items: [SCREENS[2]], total: 1 })
    open()
    await waitFor(() => expect(screen.getByTestId('proto-engine-banner')).toHaveTextContent('gpt-4.1 makes the changes'))
    press('proto-variant-btn-reimagine')
    await waitFor(() => expect(protoApi.generateScreenVariants).toHaveBeenCalledWith('prt_1', 'scr_1', { creative_range: 'reimagine', count: 2 }))
    await waitFor(() => expect(where()).toBe('/prototypes/prt_1?screen=scr_3'))
    // At a version the same place offers to use it.
    vi.mocked(protoApi.promoteScreenVariant).mockResolvedValue(SCREENS[0])
    press((await screen.findByTestId('proto-use-version')).dataset.testid!)
    await waitFor(() => expect(protoApi.promoteScreenVariant).toHaveBeenCalledWith('prt_1', 'scr_3'))
  })

  it('writes a note where the picture is pressed, and shows what a note is about', async () => {
    vi.mocked(protoApi.createPrototypeAnnotation).mockResolvedValue(NOTE)
    vi.mocked(protoApi.deletePrototypeAnnotation).mockResolvedValue({ deleted: true })
    open()
    const { contentWindow } = await frame()
    const heard = vi.spyOn(contentWindow!, 'postMessage')
    await say({ type: 'weft:proto:ready' })
    await say({ type: 'weft:proto:pin', selector: 'h1', label: 'Pricing', xPct: 20, yPct: 30 })
    expect(screen.queryByTestId('proto-pin-composer')).toBeNull()
    press('proto-pin-mode-btn')
    expect(heard).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'weft:host:inspect', enabled: true, nonce: 'word' }), '*')
    await say({ type: 'weft:proto:pin', selector: 'h1', label: 'Pricing', xPct: 20, yPct: 30 })
    write('proto-pin-input', 'One line only')
    fireEvent.keyDown(screen.getByTestId('proto-pin-input'), { key: 'Enter' })
    await waitFor(() => expect(protoApi.createPrototypeAnnotation).toHaveBeenCalledWith('prt_1', { screen_id: 'scr_1', selector: 'h1', element_label: 'Pricing', x_pct: 20, y_pct: 30, body: 'One line only', status: 'queued' }))
    expect(screen.queryByTestId('proto-pin-composer')).toBeNull()

    const note = within(await screen.findByTestId('proto-pin-card-ann_1'))
    fireEvent.click(note.getByText('Shorter, please'))
    expect(heard).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'weft:host:highlight-selector', selector: 'h1' }), '*')
    fireEvent.click(note.getByLabelText('Delete note · Shorter, please'))
    await waitFor(() => expect(protoApi.deletePrototypeAnnotation).toHaveBeenCalledWith('prt_1', 'ann_1'))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByTestId('proto-pin-mode-btn')).toHaveAttribute('aria-pressed', 'false')
  })

  it('tries a tweak on the picture at once and keeps it only when it is saved', async () => {
    open()
    const { contentWindow } = await frame()
    const heard = vi.spyOn(contentWindow!, 'postMessage')
    await say({ type: 'weft:proto:ready' })
    press('proto-insp-tweaks')
    expect(screen.queryByTestId('proto-save-tweaks-btn')).toBeNull()
    const slider = within(screen.getByTestId('proto-tweak-radius')).getByRole('slider')
    fireEvent.change(slider, { target: { value: '20' } })
    expect(heard).toHaveBeenCalledWith(expect.objectContaining({ type: 'weft:host:set-tweak', key: 'radius', value: '20px', cssVar: '--ds-radius-md' }), '*')
    fireEvent.click(screen.getByText('Undo'))
    expect(slider).toHaveValue('12')
    fireEvent.change(slider, { target: { value: '18' } })
    press('proto-save-tweaks-btn')
    await waitFor(() => expect(protoApi.updatePrototype).toHaveBeenCalledWith('prt_1', { tweaks_state: { radius: 18 } }))
    await waitFor(() => expect(screen.queryByTestId('proto-save-tweaks-btn')).toBeNull())
  })

  it('shows what each version changed, and goes back to one', async () => {
    vi.mocked(protoApi.getScreenRevisionDiff).mockResolvedValue({ prototype_id: 'prt_1', screen_id: 'scr_1', from_revision_no: 1, to_revision_no: 2, added_lines: 1, removed_lines: 1, summary: '', lines: [{ kind: 'del', old_line: 4, text: '<b>Old</b>' }, { kind: 'add', new_line: 4, text: '<b>New</b>' }] })
    vi.mocked(protoApi.restorePrototypeRevision).mockResolvedValue({ screen: SCREENS[0], revision: VERSIONS[0] })
    open()
    await frame()
    press('proto-view-versions')
    expect((await screen.findByTestId('proto-rev-row-3'))).toHaveTextContent('2 things repairedthe one you see')
    expect(screen.getByTestId('proto-rev-row-1')).toHaveTextContent('How it began')
    // Nothing stands before the first one.
    expect(screen.queryByTestId('proto-diff-rev-1')).toBeNull()
    press('proto-diff-rev-2')
    expect(await screen.findByTestId('proto-revision-diff-panel')).toHaveTextContent('+1−1')
    expect(protoApi.getScreenRevisionDiff).toHaveBeenCalledWith('prt_1', 'scr_1', 1, 2, expect.anything())
    expect(screen.getByText('<b>New</b>').closest('li')).toHaveAttribute('data-kind', 'add')
    press('proto-restore-rev-1')
    await waitFor(() => expect(protoApi.restorePrototypeRevision).toHaveBeenCalledWith('prt_1', 'scr_1', { revision_id: 'rev_1', revision_no: 1 }))
  })

  it('does not lose what was written in the source while somebody looks at the picture', async () => {
    open()
    await frame()
    press('proto-insp-code')
    expect(screen.queryByTestId('proto-save-html-btn')).toBeNull()
    write('proto-html-editor', '<h1>Mine</h1>')
    press('proto-view-picture'); press('proto-insp-code')
    expect(screen.getByTestId('proto-html-editor')).toHaveValue('<h1>Mine</h1>')
    expect(screen.getByTestId('proto-insp-code')).toHaveTextContent('unsaved')
    fireEvent.keyDown(screen.getByTestId('proto-html-editor'), { key: 's', metaKey: true })
    await waitFor(() => expect(protoApi.updatePrototypeScreen).toHaveBeenCalledWith('prt_1', 'scr_1', { html: '<h1>Mine</h1>' }))
    await waitFor(() => expect(screen.getByTestId('proto-html-editor')).toHaveValue(HTML))
  })

  it('plays in the whole window until somebody leaves', async () => {
    open()
    await frame()
    press('proto-play-mode-btn')
    expect(useUIStore.getState().zenMode).toBe(true)
    expect(screen.queryByTestId('proto-inspector')).toBeNull()
    expect(screen.queryByTestId('proto-view-picture')).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(useUIStore.getState().zenMode).toBe(false)
    press('proto-play-mode-btn')
    press('proto-leave-play')
    expect(screen.getByTestId('proto-inspector')).toBeTruthy()
    press('proto-play-mode-btn')
    cleanup()
    expect(useUIStore.getState().zenMode).toBe(false)
  })

  it('puts the panel over the picture where there is no room beside it', async () => {
    open(undefined, { width: 390 })
    await frame()
    expect(screen.getByTestId('prototype-workbench')).toHaveAttribute('data-layout', 'narrow')
    expect(screen.queryByTestId('proto-inspector')).toBeNull()
    press('proto-toggle-inspector-btn')
    expect(screen.getByTestId('proto-inspector')).toHaveAttribute('data-place', 'over')
    press('proto-sheet-scrim')
    expect(screen.queryByTestId('proto-inspector')).toBeNull()
    press('proto-toggle-inspector-btn')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('proto-inspector')).toBeNull()
    // All of what else there is stands in one menu, and handing over behind the name.
    press('proto-look')
    press('context-menu-item-mobile')
    expect(screen.queryByTestId('proto-handoff-btn')).toBeNull()
    press('page-title-menu')
    press('context-menu-item-hand')
    expect(await screen.findByTestId('proto-handoff-modal')).toBeTruthy()
  })

  it('can be made wider with the keyboard', async () => {
    open()
    await frame()
    const grip = screen.getByTestId('proto-inspector-resizer')
    expect(grip).toHaveAttribute('aria-valuenow', '320')
    fireEvent.keyDown(grip, { key: 'ArrowLeft' })
    expect(grip).toHaveAttribute('aria-valuenow', '336')
    fireEvent.doubleClick(grip)
    expect(screen.getByTestId('proto-inspector')).toHaveStyle({ width: '320px' })
  })

  it('hands over every file with what it is for, one at a time or all together', async () => {
    const made = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const names: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
    open()
    await frame()
    press('proto-handoff-btn')
    const sheet = within(await screen.findByTestId('proto-handoff-modal'))
    expect(sheet.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['PROTOTYPE.mdRead this first', 'DESIGN.mdThe design system', 'flow.jsonWhich button leads where', '01-overview.htmlThe screen “Overview”, opens by itself'])
    press('handoff-file-screens/01-overview.html')
    press('proto-download-html-btn')
    press('proto-download-all')
    await waitFor(() => expect(made).toHaveBeenCalledTimes(2))
    expect(names).toEqual(['01-overview.html', 'Pricing-Flow.zip'])
  })

  it('leaves out everything that changes something when the daemon only reads', async () => {
    useUIStore.setState({ daemonReadonly: true })
    open(undefined, { rail: true })
    await frame()
    await say(looksLike())
    expect(protoApi.reportScreenObservation).not.toHaveBeenCalled()
    for (const id of ['proto-iterate-input', 'proto-pin-mode-btn', 'proto-rail-new-screen']) expect(screen.queryByTestId(id)).toBeNull()
  })
})

describe('the check of a screen', () => {
  const openCheck = async () => { open(); await frame(); press('proto-insp-lint'); return screen.findByTestId('lint-verdict') }

  it('mends a finding exactly as it was shown, without asking a model', async () => {
    expect(await openCheck()).toHaveTextContent('Ready, and 1 could be better')
    expect(interopApi.lintPrototypeScreen).toHaveBeenCalledWith('prt_1', 'scr_1')
    const finding = screen.getByTestId('lint-issue-w1')
    expect(finding).toHaveTextContent('Text of 11px')
    // It is a place in the source, so there is nothing to point at.
    expect(within(finding).queryByTestId('lint-locate-w1')).toBeNull()
    press('lint-autofix-toggle-w1')
    expect(screen.getByTestId('lint-autofix-w1')).toHaveTextContent('font-size:11px')
    expect(protoApi.editPrototypeScreen).not.toHaveBeenCalled()
    press('lint-approve-w1')
    await waitFor(() => expect(protoApi.editPrototypeScreen).toHaveBeenCalledWith('prt_1', 'scr_1', { html: HTML.replace('11px', '12px'), prompt: 'Mended: Text of 11px', locale: 'en' }))
  })

  it('does not call a screen ready whose script fails, and mends together without closing any note', async () => {
    vi.mocked(protoApi.getPrototype).mockResolvedValue({ ...PROTO, screens: [page({ critique: { mode: 'observed_live', composite: 9, scores: {}, evaluated_at: day, issues: [
      { axis: 'runtime', severity: 'error', message: 'Live runtime error: x is not defined (line 3)' },
      { axis: 'links', severity: 'warn', selector: '[data-weft-nav="pay"]', message: 'Interactive navigation target "pay" does not match any screen slug in this prototype.' },
      { axis: 'layout', severity: 'info', selector: 'head', message: 'Missing <meta name="viewport"> declaration in raw screen HTML.' },
    ] } })] })
    const verdict = await openCheck()
    expect(verdict).toHaveAttribute('data-passed', 'false')
    expect(verdict).toHaveTextContent('Not ready: 1 must change')
    expect(within(screen.getByTestId('lint-group-must')).getByRole('listitem')).toHaveTextContent('A script failedx is not defined')
    // What the check knows as well is said once.
    expect(screen.queryByText(/viewport/i)).toBeNull()
    press('proto-autofix-btn')
    await waitFor(() => expect(protoApi.autoFixPrototypeScreen).toHaveBeenCalledWith('prt_1', 'scr_1', { resolve_queued_pins: false }))
    press('lint-ask-agent-seen-0')
    expect(useUIStore.getState().agentContextPrompt).toContain('x is not defined')
    press('lint-locate-seen-1')
  })
})

describe('the names of screens and versions', () => {
  it('finds the open one, and lists versions under the screen they were made of', () => {
    expect(screenOf(PROTO, 'checkout')?.id).toBe('scr_2')
    expect(screenOf(PROTO, 'gone')?.id).toBe('scr_1')
    expect(screenOf(undefined, null)).toBeUndefined()
    expect(screenTree(SCREENS).map(({ screen: s, versions }) => [s.id, versions.map((v) => v.id)])).toEqual([['scr_1', ['scr_3']], ['scr_2', []]])
    // A version whose screen was deleted stands on its own.
    expect(screenTree([SCREENS[2]]).map(({ screen: s }) => s.id)).toEqual(['scr_3'])
  })

  it('calls a version by what tells it apart, unless somebody gave it a name', () => {
    expect(screenName(SCREENS[2], true)).toBe('另一版 1')
    expect(screenName({ ...SCREENS[2], title: '夜里看的' }, true)).toBe('夜里看的')
    expect(screenName(SCREENS[0], true)).toBe('Overview')
  })

  it('says in words what made a version', () => {
    const of = (diff_summary: string, prompt = '') => [versionWords({ diff_summary, prompt }, true), versionWords({ diff_summary, prompt }, false)]
    expect(of('Restored from v2')).toEqual(['回到第 2 版', 'Back to version 2'])
    expect(of('Promoted variant scr_x')).toEqual(['换成了另一版', 'Another version took its place'])
    expect(of('插入三档定价方案对比')).toEqual(['插入三档定价方案对比', '插入三档定价方案对比'])
    expect(of('', '加一个表单')).toEqual(['加一个表单', '加一个表单'])
    expect(of('Applied 1 surgical HTML patch(es)', '字大一点')).toEqual(['字大一点', '字大一点'])
    expect(of('Applied 1 surgical HTML patch(es)')).toEqual(['改过一次', 'A change'])
  })
})
