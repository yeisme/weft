import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { MOBILE_MEDIA_QUERY } from '../../app/useIsMobile'
import type { AssetDTO, AssetRegionDTO, BlobDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

vi.mock('../ai/layer/useStartResearch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../features/ai/layer/useStartResearch')>()),
  useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } } }),
}))
import { AssetLightbox } from './AssetLightbox'
import { lightboxBottomInset } from './lightboxLayout'

/**
 * Quick Look is docked in the shell stage beside the one global right sidebar (Agent by default,
 * the region-aware asset inspector on its Details tab) instead of covering it. These tests mount the
 * real shell (`StudioRoutes`) so the drawer host, inspector outlet and floating composer are live.
 */

const base = {
  blob_sha256: 'a'.repeat(64),
  stage: 'curated',
  rating: 3,
  source_type: 'local',
  rights: 'internal',
  sensitivity: 'normal',
  qa_status: 'approved',
  revision: 1,
  etag: 'W/"1"',
  created_at: '2026-12-07T00:00:00Z',
  updated_at: '2026-12-07T00:00:00Z',
  tags: [],
} satisfies Partial<AssetDTO>
const imageBlob: BlobDTO = {
  sha256: 'a'.repeat(64),
  size: 2048,
  mime: 'image/png',
  media_kind: 'image',
  width: 1600,
  height: 1000,
  palette: ['#ab5a4a'],
  created_at: '2026-12-07T00:00:00Z',
}
const IMG_1: AssetDTO = { ...base, id: 'ast_img_1', title: 'Lake Poster', blob: imageBlob }
const IMG_2: AssetDTO = { ...base, id: 'ast_img_2', title: 'Harbour Poster', blob: imageBlob }
const DOC: AssetDTO = {
  ...base,
  id: 'ast_doc_1',
  title: 'Field Notes',
  blob: { ...imageBlob, mime: 'text/markdown', media_kind: 'document', palette: [] },
}
const ASSETS = [IMG_1, IMG_2, DOC]
const PIN: AssetRegionDTO = {
  id: 'reg_1',
  asset_id: 'ast_img_1',
  kind: 'pin',
  x: 0.4,
  y: 0.3,
  w: 0,
  h: 0,
  label: 'Sky',
  revision: 1,
  created_at: '2026-12-07T00:00:00Z',
  updated_at: '2026-12-07T00:00:00Z',
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

function installApi(
  regions: AssetRegionDTO[] = [],
  assets: AssetDTO[] = ASSETS,
  documents: Record<string, string> = {},
) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    const contentOf = url.match(/^\/api\/v1\/vault\/assets\/([^/?]+)\/content/)
    if (contentOf && documents[contentOf[1]!]) return new Response(documents[contentOf[1]!])
    if (url.startsWith('/api/v1/auth/status')) {
      return json({ auth_required: false, authenticated: true, readonly_mode: false })
    }
    const regionsOf = url.match(/^\/api\/v1\/vault\/assets\/([^/?]+)\/regions/)
    if (regionsOf) return json({ items: regions.filter((region) => region.asset_id === regionsOf[1]) })
    const single = url.match(/^\/api\/v1\/vault\/assets\/([^/?:]+)(\?.*)?$/)
    if (single) {
      const found = assets.find((asset) => asset.id === single[1])
      return found ? json(found) : json({ error: 'not found' }, 404)
    }
    if (url.startsWith('/api/v1/vault/assets')) {
      return json({ items: assets, total: assets.length, query_ms: 0.1 })
    }
    return json({ items: [] })
  })
}

function resetStore(over: Partial<ReturnType<typeof useUIStore.getState>> = {}) {
  useUIStore.setState({
    theme: 'light',
    sidebarCollapsed: false,
    leftDrawerWidth: 216,
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorTab: 'details',
    aiDockTab: 'thread',
    agentLocked: false,
    agentDocked: true,
    activeSessionId: null,
    agentStreaming: false,
    agentContextPrompt: null,
    selectedAssetId: null,
    selectedAssetIds: [],
    zenMode: false,
    daemonReadonly: false,
    authLocked: false,
    toasts: [],
    ...over,
  })
}

async function openQuickLook(entry = '/library?asset=ast_img_1') {
  render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <StudioRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return screen.findByTestId('asset-lightbox')
}

const closeQuickLook = async () => {
  fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())
}

const ORIGINAL_MATCH_MEDIA = Object.getOwnPropertyDescriptor(window, 'matchMedia')

/** Makes `useIsMobile` report a phone; `afterEach` restores the real `matchMedia`. */
function stubPhone() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn(
      (query: string): MediaQueryList =>
        ({
          matches: query === MOBILE_MEDIA_QUERY,
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    ),
  })
}

beforeEach(() => {
  setStudioLocale('en')
  localStorage.clear()
  resetStore()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  if (ORIGINAL_MATCH_MEDIA) Object.defineProperty(window, 'matchMedia', ORIGINAL_MATCH_MEDIA)
  else Reflect.deleteProperty(window, 'matchMedia')
  resetStore()
})

describe('Quick Look beside the global right sidebar', () => {
  it('leaves the sidebar mounted on the Agent tab with a reachable composer and the asset as context', async () => {
    installApi()
    const lightbox = await openQuickLook()
    const sidebar = screen.getByTestId('right-inspector')

    // Docked inside <main>, a sibling of the sidebar: nothing covers or duplicates it.
    expect(lightbox).toHaveAttribute('data-docked', 'true')
    expect(lightbox.closest('main')).not.toBeNull()
    expect(lightbox.contains(sidebar)).toBe(false)
    expect(sidebar.contains(lightbox)).toBe(false)
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'ai' })
    expect(screen.getByTestId('inspector-tab-ai')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByTestId('floating-agent-bar')).toBeNull()

    const input = await screen.findByTestId('drawer-thread-input')
    expect(sidebar).toContainElement(input)
    fireEvent.change(input, { target: { value: 'what is in this picture?' } })
    expect(input).toHaveValue('what is in this picture?')
    expect(await screen.findByTestId('agent-scope')).toHaveTextContent('Lake Poster')
    expect(screen.getByTestId('asset-lightbox')).toBeInTheDocument()
  })

  it('hosts the region-aware inspector on the Details tab through the inspector outlet', async () => {
    installApi([PIN])
    await openQuickLook()
    expect(screen.queryByTestId('lightbox-inspector-rail')).toBeNull()

    fireEvent.click(screen.getByTestId('inspector-tab-details'))
    const rail = within(screen.getByTestId('right-inspector')).getByTestId('lightbox-inspector-rail')
    expect(within(rail).getByTestId('lightbox-inspector-body')).toBeInTheDocument()
    await within(rail).findByTestId('asset-inspector-details')

    // Region-aware: "add region" arms the pin tool on the image instead of navigating away ...
    fireEvent.click(await within(rail).findByTestId('inspector-regions-add'))
    expect(screen.getByTestId('media-stage-image')).toHaveAttribute('data-tool-mode', 'region')
    // ... and the listed pin is focused on the image (activeRegionId reaches the inspector).
    fireEvent.click(await within(rail).findByTestId('inspector-region-focus-reg_1'))
    expect(within(rail).getByTestId('inspector-region-item-reg_1').className).toContain('bg-[var(--signal-bg)]')
  })

  it('keeps the inspector exits working from the sidebar: filter by colour leaves Quick Look with a query', async () => {
    installApi()
    await openQuickLook()
    fireEvent.click(screen.getByTestId('inspector-tab-details'))
    const rail = screen.getByTestId('lightbox-inspector-rail')
    fireEvent.click((await within(rail).findAllByRole('button', { name: /Find colours like/ }))[0])
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())
    expect((await screen.findAllByTestId('query-token-color')).length).toBeGreaterThan(0)
  })

  it('keeps Quick Look open on "mention region": the prompt reaches the visible floating composer', async () => {
    installApi([PIN])
    await openQuickLook()
    fireEvent.click(screen.getByTestId('inspector-tab-details'))
    const rail = screen.getByTestId('lightbox-inspector-rail')
    fireEvent.click(await within(rail).findByTestId('region-mention-agent-reg_1'))
    // The drawer is not on the Agent tab (the user opened Details), so the floating composer takes the
    // prompt; the region token itself renders as a chip, so the visible text is the sentence around it.
    await waitFor(() =>
      expect((screen.getByTestId('floating-agent-input') as HTMLTextAreaElement).value).toContain('Analyze the detail'),
    )
    // The file stays on the left and the pinned region list stays usable for the next mention.
    expect(screen.getByTestId('asset-lightbox')).toBeInTheDocument()
    expect(screen.getByTestId('lightbox-inspector-rail')).toBeInTheDocument()
  })

  it('drives the global drawer from the chrome toggle and the I key, which still arms the loupe on images', async () => {
    installApi()
    await openQuickLook('/library?asset=ast_doc_1')
    const toggle = screen.getByRole('button', { name: 'Toggle inspector (I)' })
    expect(toggle).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(toggle)
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'collapsed', inspectorOpen: false })
    expect(screen.queryByTestId('right-inspector')).toBeNull()
    expect(toggle).toHaveAttribute('aria-pressed', 'false')

    fireEvent.keyDown(window, { key: 'i' })
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'pinned', inspectorOpen: true })
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps I as the Pixel Loupe on image stages without touching the drawer', async () => {
    installApi()
    await openQuickLook()
    const before = { ...useUIStore.getState() }
    fireEvent.keyDown(window, { key: 'i' })
    expect(screen.getByTestId('media-stage-image')).toHaveAttribute('data-tool-mode', 'loupe')
    expect(useUIStore.getState().inspectorOpen).toBe(before.inspectorOpen)
    expect(useUIStore.getState().rightDrawerMode).toBe(before.rightDrawerMode)
  })
})

describe('Quick Look drawer reveal and restore', () => {
  it('puts a collapsed drawer back when Quick Look closes untouched', async () => {
    installApi()
    await openQuickLook()
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()

    await closeQuickLook()
    expect(screen.queryByTestId('right-inspector')).toBeNull()
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'collapsed', inspectorOpen: false, inspectorTab: 'details' })
    expect(localStorage.getItem('weft-right-drawer-mode')).toBe('collapsed')
  })

  it('returns a drawer that was open on Details to Details after showing the Agent', async () => {
    resetStore({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'details' })
    installApi()
    await openQuickLook()
    expect(useUIStore.getState().inspectorTab).toBe('ai')

    await closeQuickLook()
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'details' })
  })

  it('leaves a drawer the user already had on the Agent tab exactly as it was', async () => {
    resetStore({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'ai' })
    installApi()
    await openQuickLook()
    await closeQuickLook()
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'ai' })
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()
  })

  it('does not undo the user: a retabbed drawer keeps the tab and shows the regular inspector afterwards', async () => {
    installApi()
    await openQuickLook()
    fireEvent.click(screen.getByTestId('inspector-tab-details'))

    await closeQuickLook()
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'details' })
    expect(screen.queryByTestId('lightbox-inspector-rail')).toBeNull()
    expect(await screen.findByTestId('asset-inspector-details')).toBeInTheDocument()
  })

  it('does not collapse a drawer that is showing a live Agent run', async () => {
    installApi()
    await openQuickLook()
    act(() => useUIStore.setState({ agentStreaming: true }))

    await closeQuickLook()
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'pinned', inspectorOpen: true, inspectorTab: 'ai' })
    expect(screen.getByTestId('right-inspector')).toBeInTheDocument()
  })

  it('reveals once per Quick Look session: stepping prev/next never re-opens a drawer the user collapsed', async () => {
    installApi()
    await openQuickLook()
    fireEvent.click(screen.getByTestId('inspector-tab-details'))
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    await waitFor(() => expect(useUIStore.getState().selectedAssetId).toBe('ast_img_2'))
    expect(useUIStore.getState().inspectorTab).toBe('details')

    fireEvent.click(screen.getByTestId('right-drawer-collapse-btn'))
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    await waitFor(() => expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1'))
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'collapsed', inspectorOpen: false })
    expect(screen.queryByTestId('right-inspector')).toBeNull()
  })

  it('leaves narrow windows alone: no auto-reveal where the drawer would float over the file, and it stacks above Quick Look when opened', async () => {
    vi.stubGlobal('innerWidth', 800)
    installApi()
    await openQuickLook()
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'collapsed', inspectorOpen: false })
    expect(screen.queryByTestId('right-inspector')).toBeNull()

    fireEvent.click(screen.getByTestId('lightbox-toggle-inspector'))
    const drawer = await screen.findByTestId('right-inspector')
    expect(drawer).toHaveAttribute('data-overlay', 'true')
    expect(drawer.className).toContain('z-[calc(var(--z-lightbox-stage)_+_1)]')
  })

  it('skips the reveal in Zen mode, where no sidebar is rendered', async () => {
    resetStore({ zenMode: true })
    installApi()
    await openQuickLook()
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'collapsed', inspectorOpen: false })
    expect(screen.queryByTestId('right-inspector')).toBeNull()
  })
})

describe('Quick Look bottom chrome', () => {
  it('keeps the filmstrip and action bar clear of the stage and lifts them above the floating composer', async () => {
    installApi()
    const lightbox = await openQuickLook()
    const vars = () => ({
      action: lightbox.style.getPropertyValue('--lightbox-action-bottom'),
      filmstrip: lightbox.style.getPropertyValue('--lightbox-filmstrip-bottom'),
      clear: lightbox.style.getPropertyValue('--lightbox-bottom-clear'),
    })
    // The Agent tab is showing, so there is no floating composer: the stages reserve 144px.
    expect(vars()).toEqual({ action: '12px', filmstrip: '68px', clear: '144px' })
    expect(screen.queryByTestId('floating-agent-bar')).toBeNull()

    // Details tab: the floating composer is back at the bottom of the stage, so the chrome lifts.
    fireEvent.click(screen.getByTestId('inspector-tab-details'))
    await screen.findByTestId('floating-agent-bar')
    expect(vars()).toEqual({ action: '124px', filmstrip: '180px', clear: '256px' })
    expect(screen.getByTestId('lightbox-filmstrip').className).toContain('bottom-[var(--lightbox-filmstrip-bottom,68px)]')
  })

  it('computes one geometry for every combination of bar, filmstrip and composer', () => {
    expect(lightboxBottomInset({ actionBar: true, filmstrip: true, aboveComposer: false })).toEqual({ actionBottom: 12, filmstripBottom: 68, clear: 144 })
    expect(lightboxBottomInset({ actionBar: true, filmstrip: true, aboveComposer: true })).toEqual({ actionBottom: 124, filmstripBottom: 180, clear: 256 })
    expect(lightboxBottomInset({ actionBar: true, filmstrip: false, aboveComposer: false }).clear).toBe(56)
    expect(lightboxBottomInset({ actionBar: false, filmstrip: true, aboveComposer: false })).toEqual({ actionBottom: 12, filmstripBottom: 12, clear: 88 })
    expect(lightboxBottomInset({ actionBar: false, filmstrip: false, aboveComposer: true }).clear).toBe(132)
    expect(lightboxBottomInset({ actionBar: false, filmstrip: false, aboveComposer: false }).clear).toBe(0)
  })
})

describe('Quick Look keyboard beside the sidebar', () => {
  it('lets Esc inside the Agent composer stay with the composer, then closes from anywhere else', async () => {
    installApi()
    await openQuickLook()
    const input = await screen.findByTestId('drawer-thread-input')
    input.focus()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByTestId('asset-lightbox')).toBeInTheDocument()

    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())
  })

  it('does not step Quick Look when arrows navigate the sidebar tabs or while a popover is open', async () => {
    installApi()
    await openQuickLook()
    expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1')
    fireEvent.keyDown(screen.getByTestId('inspector-tab-ai'), { key: 'ArrowRight' })
    expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1')

    const popover = document.createElement('div')
    popover.setAttribute('data-popover-open', 'true')
    document.body.appendChild(popover)
    fireEvent.keyDown(popover, { key: 'ArrowRight' })
    expect(useUIStore.getState().selectedAssetId).toBe('ast_img_1')
    // An open popover also keeps Esc for itself: Quick Look stays until it has closed.
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByTestId('asset-lightbox')).toBeInTheDocument()
    popover.remove()

    fireEvent.keyDown(window, { key: 'ArrowRight' })
    await waitFor(() => expect(useUIStore.getState().selectedAssetId).toBe('ast_img_2'))
  })
})

describe('Quick Look on a paged document', () => {
  /** Two pages: the paginator starts a new one once a page holds 980 characters. */
  const PAGES = `# Direction\n\n${'alpha '.repeat(100)}\n\n## Texture\n\n${'bravo '.repeat(100)}`
  const selected = () => useUIStore.getState().selectedAssetId
  const counter = () => document.querySelector('.weft-reader-page-current')?.textContent

  async function openDocument(assets: AssetDTO[] = [DOC, IMG_2]) {
    installApi([], assets, { [DOC.id]: PAGES })
    await openQuickLook('/library?asset=ast_doc_1')
    const stage = await screen.findByTestId('paper-reader-stage')
    await waitFor(() => expect(counter()).toBe('00 / 02'))
    return stage
  }

  it('reads page 1 and page 2 before the third press steps to the next asset', async () => {
    await openDocument()
    const press = () => fireEvent.keyDown(screen.getByTestId('paper-reader-stage'), { key: 'ArrowRight' })

    press()
    expect(counter()).toBe('01 / 02')
    expect(selected()).toBe('ast_doc_1')
    press()
    expect(counter()).toBe('02 / 02')
    expect(selected()).toBe('ast_doc_1')
    press()
    await waitFor(() => expect(selected()).toBe('ast_img_2'))
  })

  it('steps to the previous asset from the cover', async () => {
    const stage = await openDocument([IMG_1, DOC, IMG_2])
    fireEvent.keyDown(stage, { key: 'ArrowLeft' })
    await waitFor(() => expect(selected()).toBe('ast_img_1'))
  })

  it('keeps arrows typed beside the open document with the composer and the sidebar', async () => {
    const stage = await openDocument([IMG_1, DOC, IMG_2])
    fireEvent.keyDown(stage, { key: 'ArrowRight' })
    expect(counter()).toBe('01 / 02')

    const composer = await screen.findByTestId('drawer-thread-input')
    expect(screen.getByTestId('right-inspector')).toContainElement(composer)
    composer.focus()
    // Not default-prevented, so the caret moves.
    expect(fireEvent.keyDown(composer, { key: 'ArrowLeft' })).toBe(true)
    expect(fireEvent.keyDown(composer, { key: 'ArrowRight' })).toBe(true)
    expect(counter()).toBe('01 / 02')
    expect(selected()).toBe('ast_doc_1')

    // A plain button in the sidebar still moves the sidebar's own segmented control.
    fireEvent.keyDown(screen.getByTestId('inspector-tab-ai'), { key: 'ArrowRight' })
    expect(useUIStore.getState().inspectorTab).toBe('details')
    expect(counter()).toBe('01 / 02')
    expect(selected()).toBe('ast_doc_1')
  })

  it('leaves Space closing Quick Look', async () => {
    await openDocument()
    fireEvent.keyDown(document.body, { key: ' ' })
    await waitFor(() => expect(screen.queryByTestId('asset-lightbox')).toBeNull())
  })
})

describe('Quick Look without the shell and on phones', () => {
  function renderAlone(asset: AssetDTO, onClose = vi.fn()) {
    return render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AssetLightbox
          asset={asset}
          siblings={ASSETS}
          hasPrev={false}
          hasNext
          readOnly={false}
          onClose={onClose}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          onQuickQA={vi.fn()}
          onUpdated={vi.fn()}
          onDeleted={vi.fn()}
          onFindSimilarColor={vi.fn()}
        />
      </QueryClientProvider>,
    )
  }

  it('falls back to an inline rail that mirrors the global drawer state when no shell hosts the inspector', () => {
    installApi()
    renderAlone(DOC)
    expect(screen.getByTestId('lightbox-inspector-rail').tagName).toBe('ASIDE')
    expect(useUIStore.getState().inspectorOpen).toBe(true)

    fireEvent.keyDown(window, { key: 'i' })
    expect(useUIStore.getState().inspectorOpen).toBe(false)
    expect(screen.queryByTestId('lightbox-inspector-rail')).toBeNull()
    fireEvent.keyDown(window, { key: 'i' })
    expect(screen.getByTestId('lightbox-inspector-rail')).toBeInTheDocument()
  })

  it('keeps the phone path: full-screen layer 65, local bottom sheet, titlebar chrome, drawer untouched', () => {
    stubPhone()
    installApi()
    renderAlone(IMG_1)
    const root = screen.getByTestId('asset-lightbox')
    expect(root.className).toContain('fixed')
    expect(root.className).toContain('z-[65]')
    expect(root.className).not.toContain('z-[var(--z-lightbox-stage)]')
    expect(root).toHaveAttribute('aria-modal', 'true')
    expect(root).not.toHaveAttribute('data-docked')
    expect(root.style.getPropertyValue('--lightbox-bottom-clear')).toBe('')
    expect(screen.getByTestId('lightbox-top-drag-strip')).toBeInTheDocument()
    expect(screen.getByTestId('lightbox-meta-bar')).toHaveClass('weft-lightbox-meta')

    expect(screen.queryByTestId('lightbox-inspector-sheet')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Asset details' }))
    expect(screen.getByTestId('lightbox-inspector-sheet')).toBeInTheDocument()
    expect(within(screen.getByTestId('lightbox-inspector-rail')).getByTestId('lightbox-inspector-body')).toBeInTheDocument()
    expect(useUIStore.getState()).toMatchObject({ rightDrawerMode: 'collapsed', inspectorOpen: false, inspectorTab: 'details' })
  })

  it('closes the phone overlay after "mention region", because the full-screen layer covers the composer', async () => {
    stubPhone()
    installApi([PIN])
    const onClose = vi.fn()
    renderAlone(IMG_1, onClose)
    fireEvent.click(screen.getByRole('button', { name: 'Asset details' }))
    const rail = screen.getByTestId('lightbox-inspector-rail')
    fireEvent.click(await within(rail).findByTestId('region-mention-agent-reg_1'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
