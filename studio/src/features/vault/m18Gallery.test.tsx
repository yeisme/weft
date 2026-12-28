import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { MOBILE_MEDIA_QUERY } from '../../app/useIsMobile'
import type { AssetDTO, BlobDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

vi.mock('../ai/layer/useStartResearch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../features/ai/layer/useStartResearch')>()),
  useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } } }),
}))
import { AssetInspectorHeader } from './AssetInspectorHeader'
import { AssetLightbox } from './AssetLightbox'
import { ASSET_ID_MIME, ASSET_IDS_MIME } from './dragPayload'
import { MobileAssetSheet } from './MobileAssetSheet'
import { ObjectWall } from './objects/ObjectWall'
import { ColorDots } from './place/ColorDots'

const base = {
  blob_sha256: 'a'.repeat(64),
  title: 'Lake Poster',
  stage: 'curated',
  rating: 4,
  source_type: 'local',
  rights: 'internal',
  sensitivity: 'normal',
  qa_status: 'approved',
  revision: 1,
  etag: 'W/"1"',
  created_at: '2026-12-07T00:00:00Z',
  updated_at: '2026-12-07T00:00:00Z',
} satisfies Partial<AssetDTO>
const imageBlob: BlobDTO = {
  sha256: 'a'.repeat(64),
  size: 2048,
  mime: 'image/png',
  media_kind: 'image',
  width: 1600,
  height: 1000,
  palette: ['#ab5a4a', '#5e6fb5'],
  created_at: '2026-12-07T00:00:00Z',
}

const IMAGE: AssetDTO = { ...base, id: 'ast_img', blob: imageBlob, tags: [{ ns: 'tag', value: 'poster' }] }
const VIDEO: AssetDTO = { ...IMAGE, id: 'ast_vid', blob: { ...imageBlob, mime: 'video/mp4', media_kind: 'video', duration_ms: 64000, palette: [] } }
const AUDIO: AssetDTO = { ...IMAGE, id: 'ast_aud', rating: 0, blob: { ...imageBlob, mime: 'audio/wav', media_kind: 'audio', duration_ms: 18000, palette: ['#ab5a4a'] } }
const WEB: AssetDTO = {
  ...base,
  id: 'ast_web',
  title: 'SOOTY Search Syntax Guide',
  summary: 'Minimalist query syntax for local-first creative libraries.',
  source_url: 'https://sooty.app/help/search/',
  source_type: 'web',
  blob: { ...imageBlob, mime: 'text/markdown', media_kind: 'document', palette: ['#3a8753'] },
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function mockFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.startsWith('/api/v1/auth/status')) {
      return json({ auth_required: false, authenticated: true, readonly_mode: false })
    }
    if (url.includes('/audio/')) return json({ tracks: [] })
    return json({ items: [] })
  })
}

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return writeText
}

const ORIGINAL_MATCH_MEDIA = Object.getOwnPropertyDescriptor(window, 'matchMedia')

beforeEach(() => {
  setStudioLocale('en')
  localStorage.clear()
  useUIStore.setState({ selectedAssetId: null, selectedAssetIds: [], toasts: [], daemonReadonly: false, agentDocked: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  // Phone emulation must not leak into the next test.
  if (ORIGINAL_MATCH_MEDIA) Object.defineProperty(window, 'matchMedia', ORIGINAL_MATCH_MEDIA)
  else Reflect.deleteProperty(window, 'matchMedia')
})

describe('#15 · carrying tiles off the wall', () => {
  function renderWall(checked: string[] = []) {
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <ObjectWall items={[IMAGE, AUDIO, WEB]} selectedAssetId={null} selectedAssetIds={checked} onSelectAsset={vi.fn()} onOpenAsset={vi.fn()} onToggleCheck={vi.fn()} onContextMenuAsset={vi.fn()} onColumnsChange={vi.fn()} />
      </QueryClientProvider>,
    )
  }

  function transferSpy() {
    const data: Record<string, string> = {}
    const setDragImage = vi.fn()
    const setData = vi.fn((type: string, value: string) => { data[type] = value })
    return { data, setData, setDragImage, transfer: { setData, setDragImage, effectAllowed: 'none' } }
  }

  it('writes both payload types and renders a stacked ghost with the item count', () => {
    mockFetch()
    renderWall(['ast_img', 'ast_aud', 'ast_web'])
    const { data, setDragImage, transfer } = transferSpy()
    const tile = screen.getByTestId('asset-tile-ast_img')
    fireEvent.dragStart(tile, { dataTransfer: transfer })
    expect(data[ASSET_ID_MIME]).toBe('ast_img')
    expect(JSON.parse(data[ASSET_IDS_MIME])).toEqual(['ast_img', 'ast_aud', 'ast_web'])
    expect(data['text/plain']).toContain('weft://asset/ast_aud')
    // A folder moves them or, with ⌥, adds them; another app takes a link.
    expect(transfer.effectAllowed).toBe('all')

    expect(setDragImage).toHaveBeenCalledTimes(1)
    const ghost = setDragImage.mock.calls[0][0] as HTMLElement
    expect(ghost.parentNode).toBe(document.body)
    expect(ghost.querySelectorAll('[style*="border-radius: 10px"]')).toHaveLength(3)
    expect([...ghost.querySelectorAll('span')].some((span) => span.textContent === '3')).toBe(true)

    fireEvent.dragEnd(tile)
    expect(ghost.isConnected).toBe(false)
  })

  it('drags a lone tile with a single id and an upright card', () => {
    mockFetch()
    renderWall()
    const { data, setDragImage, transfer } = transferSpy()
    fireEvent.dragStart(screen.getByTestId('asset-tile-ast_img'), { dataTransfer: transfer })
    expect(data[ASSET_IDS_MIME]).toBe('["ast_img"]')
    const ghost = setDragImage.mock.calls[0][0] as HTMLElement
    const cards = ghost.querySelectorAll('[style*="border-radius: 10px"]')
    expect(cards).toHaveLength(1)
    expect((cards[0] as HTMLElement).style.transform).toBe('rotate(0deg)')
    fireEvent.dragEnd(screen.getByTestId('asset-tile-ast_img'))
  })

  it('does not carry a sound off by its play button', async () => {
    mockFetch()
    renderWall()
    const { setData, transfer } = transferSpy()
    const play = await within(screen.getByTestId('asset-tile-ast_aud')).findByRole('button', { name: /Play audio/ })
    const event = new MouseEvent('dragstart', { bubbles: true, cancelable: true })
    Object.assign(event, { dataTransfer: transfer })
    fireEvent(play, event)
    expect(event.defaultPrevented).toBe(true)
    expect(setData).not.toHaveBeenCalled()
  })
})

describe('#16 · Quick Look 2.0', () => {
  function renderLightbox(asset: AssetDTO) {
    const onQuickRate = vi.fn()
    const utils = render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AssetLightbox
          asset={asset}
          siblings={[IMAGE, AUDIO, WEB]}
          hasPrev={false}
          hasNext
          readOnly={false}
          onClose={vi.fn()}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          onQuickQA={vi.fn()}
          onQuickRate={onQuickRate}
          onUpdated={vi.fn()}
          onDeleted={vi.fn()}
          onFindSimilarColor={vi.fn()}
        />
      </QueryClientProvider>,
    )
    return { ...utils, onQuickRate, root: utils.container.querySelector('[data-testid="asset-lightbox"]') as HTMLElement }
  }

  it('docks in the stage under the Agent bar with the filmstrip, zoom pill and localized labels', async () => {
    mockFetch()
    const { root } = renderLightbox(IMAGE)
    // Desktop: absolute inside <main> on the stage token (58, under the floating Agent bar at 60).
    expect(root.className).toContain('absolute')
    expect(root.className).toContain('z-[var(--z-lightbox-stage)]')
    expect(root.className).not.toContain('fixed')
    expect(root).toHaveAttribute('data-docked', 'true')
    expect(root).not.toHaveAttribute('aria-modal')
    expect(screen.getByTestId('lightbox-filmstrip')).toBeInTheDocument()
    expect(screen.getByTestId('lightbox-filmstrip-ast_aud')).toBeInTheDocument()
    expect(screen.getByTestId('lightbox-filmstrip-ast_img')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByTestId('lightbox-zoom-pill')).toBeInTheDocument()
    expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent('Fit')
    expect(screen.getByTestId('lightbox-inspector-rail')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close Quick Look' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next asset' })).toBeInTheDocument()
    expect(screen.getByLabelText('1 of 3')).toHaveTextContent('1 / 3')
    expect(screen.queryByLabelText('Close lightbox')).toBeNull()
    expect(screen.queryByTestId('lightbox-inspector-sheet')).toBeNull()
    await act(async () => undefined)
  })

  it('lets 0 clear only the rating and ⌘0 reset the zoom', () => {
    mockFetch()
    const { onQuickRate } = renderLightbox(IMAGE)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent('125%')

    fireEvent.keyDown(window, { key: '0', metaKey: true })
    expect(onQuickRate).not.toHaveBeenCalled()
    expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent('Fit')

    fireEvent.keyDown(window, { key: '0' })
    expect(onQuickRate).toHaveBeenCalledTimes(1)
    expect(onQuickRate).toHaveBeenCalledWith(IMAGE, 0)

    fireEvent.click(screen.getByTestId('lightbox-zoom-pill'))
    expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent('Fit')
  })

  it('exposes an explicit zoom reset control beside the zoom steppers', () => {
    mockFetch()
    renderLightbox(IMAGE)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent('125%')
    // The bare `0` key only clears the rating, so reset lives on its own labelled control.
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom (⌘0)' }))
    expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent('Fit')
  })

  it('hides the filmstrip and counter for a deep-linked asset outside the list', () => {
    mockFetch()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AssetLightbox
          asset={VIDEO}
          siblings={[IMAGE, AUDIO]}
          hasPrev={false}
          hasNext={false}
          readOnly
          onClose={vi.fn()}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          onQuickQA={vi.fn()}
          onUpdated={vi.fn()}
          onDeleted={vi.fn()}
          onFindSimilarColor={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('asset-lightbox')).toBeInTheDocument()
    expect(screen.getByTestId('media-stage-video')).toBeInTheDocument()
    expect(screen.queryByTestId('lightbox-filmstrip')).toBeNull()
    expect(screen.queryByLabelText('1 of 2')).toBeNull()
    // Read-only Quick Look keeps no rating control in its own bar; the rail's stars are disabled.
    for (const button of screen.getAllByRole('button', { name: 'Rate 5 stars' })) expect(button).toBeDisabled()
  })

  it('localizes every control in zh-CN', () => {
    setStudioLocale('zh-CN')
    mockFetch()
    renderLightbox(IMAGE)
    expect(screen.getByRole('button', { name: '关闭快速查看' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '下一项' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '放大' })).toBeInTheDocument()
    // Both the Quick Look bar and the inspector rail rate with the same wording.
    expect(screen.getAllByRole('button', { name: '评为 5 星' }).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByRole('button', { name: 'Close Quick Look' })).toBeNull()
  })
})

describe('#45 · phone asset sheet', () => {
  it('holds the same details as the panel beside the library, and can be closed without dragging', async () => {
    mockFetch().mockImplementation(async (input) => (/\/vault\/assets\/ast_img$/.test(String(input)) ? json(IMAGE) : json({ items: [] })))
    const [onClose, onFilterByTag] = [vi.fn(), vi.fn()]
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter><MobileAssetSheet asset={IMAGE} readOnly={false} onOpenLightbox={vi.fn()} onFilterByTag={onFilterByTag} onClose={onClose} /></MemoryRouter>
      </QueryClientProvider>,
    )
    const sheet = screen.getByRole('dialog', { name: 'Asset details' })
    expect(within(sheet).getByTestId('asset-inspector-details')).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'poster' }))
    expect(onFilterByTag).toHaveBeenCalledWith('poster')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close asset details' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await act(async () => undefined)
  })
})

describe('Inspector header (#14)', () => {
  it('uses click-to-copy swatches with a filter shortcut and localized rating labels', () => {
    const onFilterByColor = vi.fn()
    render(
      <AssetInspectorHeader
        asset={IMAGE}
        titleDraft="Lake Poster"
        readOnly={false}
        onTitleChange={vi.fn()}
        onTitleCommit={vi.fn()}
        onRate={vi.fn()}
        onFilterByColor={onFilterByColor}
        onDelete={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Find colours like #ab5a4a' }))
    expect(onFilterByColor).toHaveBeenCalledWith('#ab5a4a')
    expect(screen.getByRole('button', { name: 'Rate 3 stars' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Rating' })).toBeInTheDocument()
  })

  it('writes a colour down as HEX, RGB or OKLCH from the right click', async () => {
    const writeText = stubClipboard()
    render(<ColorDots colors={['#ab5a4a', '#5e6fb5']} onFind={vi.fn()} />)
    fireEvent.contextMenu(screen.getByTestId('color-dots'))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy rgb(171 90 74)' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('rgb(171 90 74)'))
    fireEvent.contextMenu(screen.getByTestId('color-dots'))
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Copy oklch\(56\.0% / }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(expect.stringMatching(/^oklch\(56\.0% 0\.1\d\d 32\)$/)))
  })
})

describe('#45 · LibraryPage mounts the sheet only below 768px', () => {
  const ASSETS = [IMAGE, AUDIO]

  function mockPhoneMedia() {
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

  function renderLibrary() {
    mockFetch().mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/auth/status')) {
        return json({ auth_required: false, authenticated: true, readonly_mode: false })
      }
      if (url.startsWith('/api/v1/vault/assets')) return json({ items: ASSETS, total: 2, query_ms: 0.1 })
      if (url.includes('/audio/')) return json({ tracks: [] })
      return json({ items: [] })
    })
    return render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/library']}>
          <StudioRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('opens the asset sheet when a tile is tapped on a phone, and closes it', async () => {
    mockPhoneMedia()
    renderLibrary()
    await screen.findByTestId('asset-tile-ast_img')
    expect(screen.queryByTestId('mobile-asset-sheet')).toBeNull()
    fireEvent.click(screen.getByTestId('asset-tile-ast_img').querySelector('[role="button"]') as HTMLElement)
    await screen.findByTestId('mobile-asset-sheet')
    expect(useUIStore.getState().selectedAssetId).toBe('ast_img')
    fireEvent.click(screen.getByRole('button', { name: 'Close asset details' }))
    await waitFor(() => expect(screen.queryByTestId('mobile-asset-sheet')).toBeNull())
    expect(useUIStore.getState().selectedAssetId).toBeNull()
  })

  it('never renders the sheet on desktop', async () => {
    renderLibrary()
    await screen.findByTestId('asset-tile-ast_img')
    fireEvent.click(screen.getByTestId('asset-tile-ast_img').querySelector('[role="button"]') as HTMLElement)
    expect(useUIStore.getState().selectedAssetId).toBe('ast_img')
    expect(screen.queryByTestId('mobile-asset-sheet')).toBeNull()

  })
})
