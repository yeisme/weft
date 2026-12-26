import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioRoutes } from '../../app/AppRoutes'
import { MOBILE_MEDIA_QUERY } from '../../app/useIsMobile'
import type { AssetDTO, BlobDTO } from '../../api/types.gen'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

vi.mock('../ai/layer/useStartResearch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../features/ai/layer/useStartResearch')>()),
  useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } } }),
}))
import { AssetCardHoverBar } from './AssetCardHoverBar'
import { AssetInspectorHeader } from './AssetInspectorHeader'
import { AssetLightbox } from './AssetLightbox'
import { AudioCardPreview } from './AudioCardPreview'
import { ColorSwatchCopy } from './ColorSwatchCopy'
import { CodeStageCard } from './CodeStageCard'
import { ASSET_ID_MIME, ASSET_IDS_MIME } from './dragPayload'
import { LibraryColorRibbon } from './LibraryColorRibbon'
import { MobileAssetSheet } from './MobileAssetSheet'
import { ObjectWall } from './objects/ObjectWall'
import { AssetTile } from './AssetTile'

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
const CODE: AssetDTO = {
  ...base,
  id: 'ast_code',
  title: 'bitset.go',
  language: 'go',
  excerpt: 'func (b *Bitset) And(other *Bitset) { ... }',
  source_type: 'cli',
  blob: { ...imageBlob, mime: 'text/plain', media_kind: 'document', palette: [] },
}
const WEB: AssetDTO = {
  ...base,
  id: 'ast_web',
  title: 'SOOTY Search Syntax Guide',
  summary: 'Minimalist query syntax for local-first creative libraries.',
  source_url: 'https://sooty.app/help/search/',
  source_type: 'web',
  blob: { ...imageBlob, mime: 'text/markdown', media_kind: 'document', palette: ['#3a8753'] },
}
const NOTE: AssetDTO = {
  ...WEB,
  id: 'ast_note',
  title: 'Warm paper notes',
  source_url: undefined,
  source_type: 'local',
  note: 'A quiet system built on a Swiss grid.',
  tags: [{ ns: 'tag', value: 'poster' }, { ns: 'tag', value: 'paper' }],
}
const HTML: AssetDTO = { ...base, id: 'ast_html', blob: { ...imageBlob, mime: 'text/html', media_kind: 'interactive', palette: [] } }

const FACETS = {
  total: 124,
  untagged_count: 0,
  by_stage: {},
  by_media_kind: {},
  by_source_type: {},
  by_aspect: {},
  by_qa: {},
  tags: [],
  top_colors: ['#ab5a4a', '#5e6fb5'],
  smart_folder_counts: {},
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

function borderUtilities(el: Element): string[] {
  return [...el.classList].filter((cls) => /^border(-(t|b|l|r|x|y))?$/.test(cls))
}

function renderTile(asset: AssetDTO, props: Partial<React.ComponentProps<typeof AssetTile>> = {}) {
  const onSelect = vi.fn()
  const onOpen = vi.fn()
  const utils = render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <div className="group">
        <AssetTile
          asset={asset}
          active={false}
          checked={false}
          anyChecked={false}
          onSelect={onSelect}
          onOpen={onOpen}
          onToggleCheck={vi.fn()}
          {...props}
        />
      </div>
    </QueryClientProvider>,
  )
  return { ...utils, onSelect, onOpen, tile: utils.container.querySelector('[data-asset-tile]') as HTMLElement }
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

describe('#09 · frameless editorial cards', () => {
  it.each([
    ['image', IMAGE],
    ['video', VIDEO],
    ['audio', AUDIO],
    ['code', CODE],
    ['web', WEB],
    ['note', NOTE],
    ['interactive', HTML],
  ] as const)('%s tile has no second structural stroke inside the card root', (_kind, asset) => {
    const { tile } = renderTile(asset)
    expect(tile).toBeInTheDocument()
    for (const el of Array.from(tile.querySelectorAll('*'))) {
      // Controls may keep their own outline; structural wells, pills and bars may not.
      if (el.closest('button, a, input, textarea, select, [role="slider"]')) continue
      expect(borderUtilities(el), `<${el.tagName.toLowerCase()} class="${el.className}">`).toEqual([])
    }
  })

  it('gives every kind of asset the same card: one class, one radius, one selection', () => {
    const frames = [IMAGE, VIDEO, AUDIO, CODE, WEB, NOTE, HTML].map((asset) => {
      const { tile, unmount } = renderTile(asset, { active: true })
      const frame = tile.className
      // Document folds live inside the common frame and turn with the page.
      expect(tile.innerHTML, asset.id).not.toMatch(/at-stack|weft-paper-corner|h-\[3px\]|linear-gradient\(225deg/)
      const paper = [NOTE, CODE, WEB, HTML].includes(asset)
      expect(tile.querySelectorAll('.weft-doc-front.at-fold')).toHaveLength(paper ? 1 : 0)
      unmount()
      return frame
    })
    expect(new Set(frames).size).toBe(1)
    expect(frames[0]).toContain('at-card')
    expect(frames[0]).toContain('outline-[var(--signal)]')
    expect(frames[0]).not.toMatch(/rounded-/)
  })

  it('ends every text, code and sound card with the same line: stage, then date', () => {
    for (const asset of [AUDIO, CODE, WEB, NOTE, HTML]) {
      const { tile, unmount } = renderTile(asset)
      const meta = tile.querySelectorAll('.weft-doc-meta')
      expect(meta, asset.id).toHaveLength(1)
      expect(meta[0], asset.id).toHaveTextContent('Curated')
      expect(meta[0].querySelector('time'), asset.id).toHaveTextContent('2026-12-07')
      unmount()
    }
  })

  it('frames a picture in one mat whose window holds everything drawn over it', () => {
    const { tile } = renderTile(IMAGE)
    const mats = tile.querySelectorAll('.at-mat')
    expect(mats).toHaveLength(1)
    const window = mats[0].firstElementChild as HTMLElement
    expect(window).toHaveAttribute('data-mat-window')
    expect(window).toContainElement(tile.querySelector('img'))
    expect(window).toContainElement(screen.getByTestId('image-caption-ast_img'))
    expect(tile.querySelector('.rounded-\\[inherit\\]')).toBeInTheDocument()
    expect(tile.querySelector('.rounded-\\[12px\\], .rounded-\\[10px\\]')).toBeNull()
    const caption = screen.getByTestId('image-caption-ast_img')
    expect(caption.className).toContain('group-hover:opacity-100')
    expect(caption.className).toContain('group-focus-within:opacity-100')
    expect(caption.getAttribute('style')).toContain('rgba(10, 10, 9, 0.72)')
    expect(caption).not.toHaveAttribute('aria-hidden')
    expect(tile.innerHTML).not.toContain('#f5b942')
  })

  it('keeps a visible focus ring on the interactive surface', () => {
    const { tile } = renderTile(NOTE)
    const surface = tile.querySelector('[role="button"]') as HTMLElement
    expect(surface.className).not.toContain('focus:outline-none')
    expect(surface.className).toContain('focus-visible:ring-2')
    expect(surface.className).toContain('focus-visible:ring-[var(--focus-ring)]')
    expect(surface.className).toContain('rounded-[inherit]')
  })

  it('separates the tile keyboard target from the note controls and the decorative light', () => {
    const { tile, onSelect, onOpen } = renderTile(NOTE)
    const surface = tile.querySelector<HTMLElement>('[role="button"]')!
    expect(surface.querySelector('button, a, [role="slider"]')).toBeNull()
    expect(tile.querySelector('.weft-spotlight')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Flip card' }), { key: 'Enter' })
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.keyDown(surface, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledOnce()
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('caps the media caption at five palette dots and paints stars from --star', () => {
    const manyColours = ['#ab5a4a', '#5e6fb5', '#3a8753', '#bc7c40', '#997bc4', '#c36e87', '#1c9f8f']
    renderTile({ ...IMAGE, id: 'ast_seven', blob: { ...imageBlob, palette: manyColours } })
    const caption = screen.getByTestId('image-caption-ast_seven')
    const dots = Array.from(caption.querySelectorAll<HTMLElement>('span[style*="background-color"]'))
    // One stage dot plus at most five palette dots, whatever the extracted palette length.
    expect(dots).toHaveLength(6)
    // Star yellow comes from the theme token, never a literal hex.
    expect(caption.innerHTML).not.toMatch(/e2b24f/i)
    expect(screen.getByTestId('tile-rating-ast_seven').className).toContain('text-[var(--star)]')
  })

  it('renders the paper note, code and bookmark cards on the same paper', () => {
    const { container, unmount } = renderTile(NOTE)
    // One paper tone for every kind: a note is not tinted, and its corner is not folded.
    expect(container.querySelector('[style*="--star) 5%"]')).toBeNull()
    expect(screen.getByText('Warm paper notes').style.fontFamily).toContain('New York')
    // Tags and the character count are resting-hidden on the paper card.
    expect(screen.getByText('#poster').closest('.opacity-0')).toBeInTheDocument()
    expect(screen.getByText('#poster').closest('.group-hover\\:opacity-100')).toBeInTheDocument()
    unmount()

    const code = renderTile(CODE)
    // The source sits on an ink window; the card around it stays paper.
    const stage = code.tile.querySelector('.bg-\\[var\\(--code-stage\\)\\]') as HTMLElement
    expect(stage).toBeInTheDocument()
    expect(stage).not.toContainElement(screen.getByText('bitset.go'))
    expect(screen.getByText(/func \(b \*Bitset\)/).className).toContain('var(--code-syn-keyword)')
    expect(screen.getByRole('button', { name: 'Copy source' })).toBeInTheDocument()
    code.unmount()

    renderTile(WEB)
    expect(screen.getAllByText('sooty.app')).toHaveLength(1)
    // The site's colour marks its initial in the badge instead of a band across the card.
    const initial = screen.getByText('S', { selector: 'span[aria-hidden]' })
    expect(initial.nextElementSibling).toHaveTextContent('sooty.app')
    expect(initial.getAttribute('style')).toMatch(/#3a8753|rgb\(58, 135, 83\)/)
    expect(screen.getByRole('link', { name: 'Open sooty.app in a new tab' })).toHaveAttribute('rel', 'noopener noreferrer')
  })
})

describe('#15 · hover star scrub and stacked drag ghost', () => {
  it('opens the scrubber from the rate trigger and commits a clicked star', () => {
    const onQuickRate = vi.fn()
    render(<AssetCardHoverBar asset={IMAGE} onOpen={vi.fn()} onQuickRate={onQuickRate} />)
    fireEvent.click(screen.getByTestId('hover-rate-ast_img'))
    const picker = screen.getByTestId('hover-rate-picker-ast_img')
    expect(picker).toHaveAttribute('data-weft-no-drag')
    fireEvent.click(screen.getByTestId('hover-rate-star-ast_img-5'))
    expect(onQuickRate).toHaveBeenCalledWith(IMAGE, 5)
  })

  it('previews while sliding and commits the star under the pointer on release', () => {
    const onQuickRate = vi.fn()
    render(<AssetCardHoverBar asset={IMAGE} onOpen={vi.fn()} onQuickRate={onQuickRate} />)
    fireEvent.click(screen.getByTestId('hover-rate-ast_img'))
    const picker = screen.getByTestId('hover-rate-picker-ast_img')
    picker.getBoundingClientRect = () => ({ left: 0, width: 100, top: 0, height: 28 }) as DOMRect
    fireEvent.pointerMove(picker, { clientX: 10 })
    expect(screen.getByTestId('hover-rate-star-ast_img-1')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('hover-rate-star-ast_img-2')).toHaveAttribute('aria-pressed', 'false')
    fireEvent.pointerMove(picker, { clientX: 90 })
    expect(screen.getByTestId('hover-rate-star-ast_img-5')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.pointerUp(picker, { clientX: 90 })
    expect(onQuickRate).toHaveBeenCalledTimes(1)
    expect(onQuickRate).toHaveBeenCalledWith(IMAGE, 5)
  })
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

describe('#12 · ink-stage code card copy', () => {
  it('copies the complete source, announces it and restores the icon after 1.2s', async () => {
    const source = 'package bitset\n\nfunc (b *Bitset) And(other *Bitset) { ... }\n'
    mockFetch().mockImplementation(async (input) =>
      String(input).includes('/vault/assets/ast_code/') ? new Response(source, { status: 200 }) : json({ items: [] }),
    )
    const writeText = stubClipboard()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <CodeStageCard asset={CODE} isHero={false} />
      </QueryClientProvider>,
    )
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Copy source' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(source))
    expect(status.textContent).toBe('Source copied')
    await waitFor(() => expect(status.textContent).toBe(''), { timeout: 2500 })
    expect(screen.getByRole('button', { name: 'Copy source' })).toBeInTheDocument()
  })

  it('falls back to the longest inline text when the document is unreachable', async () => {
    mockFetch().mockImplementation(async (input) =>
      String(input).includes('/vault/assets/ast_code/') ? json({ nope: true }, 500) : json({ items: [] }),
    )
    const writeText = stubClipboard()
    render(<CodeStageCard asset={CODE} isHero />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy source' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(CODE.excerpt))
  })
})

describe('#13 · bookmark card', () => {
  it('opens the original page without changing the library selection', () => {
    const openExternal = vi.spyOn(host, 'openExternal').mockResolvedValue(undefined)
    const { onSelect } = renderTile(WEB)
    const link = screen.getByRole('link', { name: 'Open sooty.app in a new tab' })
    expect(link).toHaveAttribute('target', '_blank')
    fireEvent.click(link)
    expect(openExternal).toHaveBeenCalledWith('https://sooty.app/help/search/')
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('#14 · colour spectrum ribbon and swatch copy', () => {
  it('clusters real colours into hue dots and keeps a single color: predicate', async () => {
    const fetchMock = mockFetch()
    fetchMock.mockImplementation(async (input) => (String(input).includes('/vault/facets') ? json(FACETS) : json({ items: [] })))
    const onChangeQuery = vi.fn()
    const client = createStudioQueryClient()
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <LibraryColorRibbon query="" onChangeQuery={onChangeQuery} />
      </QueryClientProvider>,
    )
    await screen.findByTestId('library-color-ribbon-toggle')
    const toggle = screen.getByTestId('library-color-ribbon-toggle')
    expect(toggle.className).toContain('focus-visible:ring-2')
    expect(toggle.className).toContain('focus-visible:ring-[var(--focus-ring)]')
    expect(screen.queryByTestId('ribbon-hue-30')).toBeNull()
    fireEvent.click(toggle)
    const hue30 = screen.getByTestId('ribbon-hue-30')
    expect(hue30).toHaveAttribute('aria-label', 'Hue 30°, about 124 items')
    expect(hue30).toHaveAttribute('title', '#ab5a4a')
    expect(hue30.className).toContain('focus-visible:ring-2')
    expect(hue30.className).toContain('focus-visible:ring-[var(--focus-ring)]')
    expect(screen.getByTestId('ribbon-hue-270')).toBeInTheDocument()
    const toneMono = screen.getByTestId('ribbon-tone-mono')
    expect(toneMono.className).toContain('whitespace-nowrap')
    expect(toneMono.className).toContain('shrink-0')
    expect(screen.queryByTestId('ribbon-hue-0')).toBeNull()
    expect(JSON.parse(localStorage.getItem('weft-color-ribbon:v1') ?? '{}')).toEqual({ v: 1, open: true })
    fireEvent.click(screen.getByTestId('ribbon-hue-30'))
    expect(onChangeQuery).toHaveBeenLastCalledWith('color:#ab5a4a')

    rerender(
      <QueryClientProvider client={client}>
        <LibraryColorRibbon query="tag:ui color:#ab5a4a" onChangeQuery={onChangeQuery} />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByTestId('ribbon-hue-270'))
    expect(onChangeQuery).toHaveBeenLastCalledWith('tag:ui color:#5e6fb5')
    fireEvent.click(screen.getByTestId('ribbon-tone-mono'))
    expect(onChangeQuery).toHaveBeenLastCalledWith('tag:ui color:mono')
    fireEvent.click(screen.getByTestId('ribbon-clear'))
    expect(onChangeQuery).toHaveBeenLastCalledWith('tag:ui')
  })

  it('copies a swatch in the chosen format and persists weft-color-format:v1', async () => {
    const writeText = stubClipboard()
    render(<ColorSwatchCopy palette={['#ab5a4a', '#5e6fb5']} onFilterByColor={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy #AB5A4A' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('#AB5A4A'))
    expect(useUIStore.getState().toasts.some((toast) => toast.title === 'Copied #AB5A4A')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'OKLCH' }))
    expect(JSON.parse(localStorage.getItem('weft-color-format:v1') ?? '{}')).toEqual({ v: 1, format: 'oklch' })
    fireEvent.click(screen.getByRole('button', { name: /^Copy oklch\(56\.0% 0\.1\d\d 32\)$/ }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(expect.stringMatching(/^oklch\(56\.0% 0\.1\d\d 32\)$/)))
    expect(screen.getByTestId('inspector-color-value').textContent).toMatch(/^oklch\(56\.0% 0\.1\d\d 32\)$/)
  })

  it('shows the localized hue label in zh-CN', async () => {
    setStudioLocale('zh-CN')
    mockFetch().mockImplementation(async (input) =>
      String(input).includes('/vault/facets') ? json({ ...FACETS, total: 9, top_colors: ['#ab5a4a'] }) : json({ items: [] }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <LibraryColorRibbon query="" onChangeQuery={vi.fn()} />
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByTestId('library-color-ribbon-toggle'))
    await screen.findByTestId('ribbon-hue-30')
    expect(screen.getByTestId('ribbon-hue-30')).toHaveAttribute('aria-label', '色相 30°，约 9 项')
    expect(screen.getByTestId('ribbon-tone-mono')).toHaveTextContent('单色')
  })

  it('shows a retry state when colour facets fail instead of implying an empty spectrum', async () => {
    mockFetch().mockResolvedValue(
      new Response(JSON.stringify({ error: 'facets unavailable' }), { status: 503 }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <LibraryColorRibbon query="" onChangeQuery={vi.fn()} />
      </QueryClientProvider>,
    )
    expect(await screen.findByTestId('library-color-ribbon-retry')).toHaveTextContent('Retry colour data')
    fireEvent.click(screen.getByTestId('library-color-ribbon-toggle'))
    expect(screen.getByTestId('library-color-ribbon-error')).toHaveTextContent('Colour data is unavailable.')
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

describe('#22 · tinted audio card', () => {
  it('tints from the cover colour and exposes the waveform as a slider while keeping test ids', async () => {
    mockFetch()
    const { container } = render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AudioCardPreview asset={AUDIO} stageColor="#c26a3d" topTags={['rain']} cardScale="md" />
      </QueryClientProvider>,
    )
    const root = screen.getByTestId('audio-card-ast_aud')
    expect(root.style.getPropertyValue('--music-accent')).toBe('#ab5a4a')
    expect(root.getAttribute('style')).toContain('color-mix(in srgb, var(--music-accent) 8%, var(--bg-surface))')
    const wave = screen.getByTestId('audio-tile-wave-ast_aud')
    expect(wave).toHaveAttribute('role', 'slider')
    expect(wave).toHaveAttribute('aria-valuenow', '0')
    expect(wave).toHaveAttribute('aria-valuemax', '18')
    expect(wave.querySelectorAll('rect')).toHaveLength(32)
    expect(screen.getByTestId('audio-progress-ast_aud').style.width).toBe('0%')
    expect(screen.getByTestId('audio-play-toggle-ast_aud')).toHaveAttribute('aria-pressed', 'false')
    for (const el of Array.from(container.querySelectorAll('*'))) {
      if (el.closest('button, [role="slider"]')) continue
      expect(borderUtilities(el), el.className).toEqual([])
    }
    await act(async () => undefined)
  })
})

describe('#45 · phone asset sheet', () => {
  it('renders 44px tag chips, swatches, rating, stage and play-to-mini-player for audio', async () => {
    stubClipboard()
    const onRate = vi.fn()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MobileAssetSheet
          asset={AUDIO}
          readOnly={false}
          onRate={onRate}
          onUpdated={vi.fn()}
          onOpenLightbox={vi.fn()}
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('mobile-asset-sheet')).toBeInTheDocument()
    const tags = screen.getByTestId('mobile-asset-sheet-tags')
    expect(tags).toHaveTextContent('#poster')
    for (const chip of Array.from(tags.children)) expect(chip.className).toContain('min-h-11')
    expect(screen.getByRole('button', { name: 'Play in mini-player' })).toBeInTheDocument()
    expect(screen.getByTestId('inspector-color-swatches')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Stage' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Rate 5 stars' }))
    expect(onRate).toHaveBeenCalledWith(AUDIO, 5)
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
