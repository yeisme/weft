import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, AssetRegionDTO } from '../../../api/types.gen'
import { host } from '../../../host'
import { setStudioLocale } from '../../../i18n'
import { regionCompanionCopy } from '../../../i18n/regionCompanionCopy'
import { createStudioQueryClient } from '../../../state/queryClient'

vi.mock('../../ai/layer/useStartResearch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../features/ai/layer/useStartResearch')>()),
  useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } } }),
}))
import { useUIStore } from '../../../state/ui'
import { AssetLightbox } from '../AssetLightbox'
import {
  formatOklch,
  formatRgb,
  hexToRgb,
  rgbToHex,
  rgbToOklch,
  sampleColorFromRgb,
} from './colorSpace'
import { PixelLoupeTool } from './PixelLoupeTool'

const IMAGE_ASSET: AssetDTO = {
  id: 'ast_poster_01',
  blob_sha256: 'b'.repeat(64),
  blob: {
    sha256: 'b'.repeat(64),
    size: 4096,
    mime: 'image/png',
    media_kind: 'image',
    width: 1600,
    height: 1000,
    palette: ['#ab5a4a', '#5e6fb5'],
    created_at: '2026-12-18T00:00:00Z',
  },
  title: 'Swiss Poster Study',
  stage: 'curated',
  rating: 4,
  source_type: 'local',
  rights: 'internal',
  sensitivity: 'normal',
  qa_status: 'approved',
  preview_url: '/api/v1/vault/assets/ast_poster_01/preview1024',
  revision: 1,
  etag: 'W/"1"',
  created_at: '2026-12-18T00:00:00Z',
  updated_at: '2026-12-18T00:00:00Z',
}

const SIBLING_ASSET: AssetDTO = {
  ...IMAGE_ASSET,
  id: 'ast_poster_02',
  title: 'Type Grid Study',
}

const SAMPLE_REGION: AssetRegionDTO = {
  id: 'reg_cta_01',
  asset_id: 'ast_poster_01',
  kind: 'rect',
  x: 0.2,
  y: 0.3,
  w: 0.25,
  h: 0.15,
  label: 'Hero CTA',
  note: 'Warm terracotta accent with generous padding.',
  color_hex: '#ab5a4a',
  tags: ['cta', 'nav'],
  revision: 1,
  created_at: '2026-12-18T00:00:00Z',
  updated_at: '2026-12-18T00:00:00Z',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function makeMockCanvasContext(pixel: [number, number, number, number], throwOnRead = false) {
  return {
    imageSmoothingEnabled: true,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    drawImage: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    getImageData: vi.fn((_sx: number, _sy: number, sw: number, sh: number) => {
      if (throwOnRead) {
        throw new DOMException('The canvas has been tainted by cross-origin data.', 'SecurityError')
      }
      const data = new Uint8ClampedArray(sw * sh * 4)
      for (let i = 0; i < sw * sh; i += 1) {
        data[i * 4] = pixel[0]
        data[i * 4 + 1] = pixel[1]
        data[i * 4 + 2] = pixel[2]
        data[i * 4 + 3] = pixel[3]
      }
      return { data, width: sw, height: sh } as ImageData
    }),
  } as unknown as CanvasRenderingContext2D
}

function createReadyImage(width = 200, height = 100): HTMLImageElement {
  const img = document.createElement('img')
  Object.defineProperty(img, 'complete', { value: true, configurable: true })
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true })
  Object.defineProperty(img, 'naturalHeight', { value: height, configurable: true })
  img.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  return img
}

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({
    selectedAssetId: null,
    agentContextPrompt: null,
    floatingComposerOpen: false,
    agentDocked: true,
    toasts: [],
    daemonReadonly: false,
    reducedMotion: false,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('colorSpace conversions', () => {
  it('converts sRGB <-> HEX / RGB / OKLCH accurately with zero dependencies', () => {
    expect(rgbToHex(171, 90, 74)).toBe('#AB5A4A')
    expect(hexToRgb('#ab5a4a')).toEqual({ r: 171, g: 90, b: 74 })
    expect(hexToRgb('#fff')).toEqual({ r: 255, g: 255, b: 255 })

    // Reference swatches from docs/visual-design-system.md §2.6
    const terracotta = rgbToOklch(171, 90, 74)
    expect(terracotta.l).toBeCloseTo(0.56, 2)
    expect(terracotta.c).toBeCloseTo(0.11, 2)
    expect(Math.round(terracotta.h)).toBe(32)
    expect(formatOklch(terracotta)).toMatch(/^oklch\(56\.0% 0\.109 32\)$/)
    expect(formatRgb({ r: 171, g: 90, b: 74 })).toBe('rgb(171, 90, 74)')

    // Achromatic greys normalize chroma and hue to 0
    const grey = sampleColorFromRgb(128, 128, 128)
    expect(grey.oklch.c).toBe(0)
    expect(grey.oklch.h).toBe(0)
    expect(grey.oklchCss).toMatch(/^oklch\(\d+\.\d% 0\.000 0\)$/)

    // Contrast ink adapts between pure white and pure black
    expect(sampleColorFromRgb(255, 255, 255).contrastInk).toBe('#161513')
    expect(sampleColorFromRgb(16, 16, 16).contrastInk).toBe('#fffefb')
  })

  it('keeps en and zh-CN Wave 1B copy keys 100% aligned', () => {
    const enKeys = Object.keys(regionCompanionCopy.en).sort()
    const zhKeys = Object.keys(regionCompanionCopy['zh-CN']).sort()
    expect(zhKeys).toEqual(enKeys)
    for (const key of enKeys) {
      expect(regionCompanionCopy.en[key as keyof typeof regionCompanionCopy.en].length).toBeGreaterThan(0)
      expect(regionCompanionCopy['zh-CN'][key as keyof typeof regionCompanionCopy['zh-CN']].length).toBeGreaterThan(0)
    }
  })
})

describe('PixelLoupeTool eyedropper', () => {
  it('renders 11x11 loupe, copies HEX on click and OKLCH on Shift+Click, and triggers similar color / save swatch', async () => {
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue()
    const ctx = makeMockCanvasContext([171, 90, 74, 255])
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)

    const img = createReadyImage(200, 100)
    const onFindSimilarColor = vi.fn()
    const onSaveSwatch = vi.fn().mockResolvedValue(undefined)

    render(
      <PixelLoupeTool
        active
        imageEl={img}
        imageSrc="/poster.png"
        onFindSimilarColor={onFindSimilarColor}
        onSaveSwatch={onSaveSwatch}
      />,
    )

    const overlay = screen.getByTestId('pixel-loupe-overlay')
    overlay.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

    fireEvent.mouseMove(overlay, { clientX: 100, clientY: 50 })
    expect(screen.getByTestId('pixel-loupe-lens')).toBeInTheDocument()
    expect(screen.getByTestId('pixel-loupe-hex')).toHaveTextContent('#AB5A4A')
    expect(screen.getByTestId('pixel-loupe-oklch').textContent).toMatch(/^oklch\(56\.0% 0\.109 32\)$/)
    expect(screen.getByTestId('pixel-loupe-rgb')).toHaveTextContent('rgb(171, 90, 74)')

    fireEvent.click(overlay, { clientX: 100, clientY: 50 })
    await waitFor(() => expect(copySpy).toHaveBeenCalledWith('#AB5A4A'))

    fireEvent.click(overlay, { clientX: 100, clientY: 50, shiftKey: true })
    await waitFor(() =>
      expect(copySpy).toHaveBeenLastCalledWith(expect.stringMatching(/^oklch\(56\.0% 0\.109 32\)$/)),
    )

    fireEvent.click(screen.getByTestId('loupe-find-similar-btn'))
    expect(onFindSimilarColor).toHaveBeenCalledWith('#AB5A4A')

    fireEvent.click(screen.getByTestId('loupe-save-swatch-btn'))
    await waitFor(() =>
      expect(onSaveSwatch).toHaveBeenCalledWith(
        expect.objectContaining({ hex: '#AB5A4A' }),
        expect.objectContaining({ x: 0.5, y: 0.5 }),
      ),
    )
  })

  it('shows a graceful error banner instead of throwing when canvas pixel read is tainted', () => {
    const taintedCtx = makeMockCanvasContext([0, 0, 0, 255], true)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(taintedCtx)
    const img = createReadyImage(200, 100)

    render(<PixelLoupeTool active imageEl={img} imageSrc="https://cdn.example/img.png" />)

    expect(screen.getByTestId('pixel-loupe-tainted')).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('No colour to pick here')
    expect(screen.queryByTestId('pixel-loupe-lens')).toBeNull()
  })
})

describe('Lightbox Region Pin, Inspector integration and shortcuts R/I', () => {
  function mountLightbox(initialRegions: AssetRegionDTO[] = [SAMPLE_REGION]) {
    let regions = [...initialRegions]
    const calls: Array<{ method: string; url: string; body?: unknown }> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ method, url, body })

      if (url.endsWith(`/vault/assets/${IMAGE_ASSET.id}/regions`) && method === 'GET') {
        return json({ items: regions })
      }
      if (url.endsWith(`/vault/assets/${IMAGE_ASSET.id}/regions`) && method === 'POST') {
        const created: AssetRegionDTO = {
          id: `reg_new_${regions.length + 1}`,
          asset_id: IMAGE_ASSET.id,
          kind: body.kind ?? 'pin',
          x: body.x,
          y: body.y,
          w: body.w ?? 0,
          h: body.h ?? 0,
          label: body.label ?? 'New region',
          note: body.note ?? '',
          color_hex: body.color_hex,
          tags: body.tags ?? [],
          revision: 1,
          created_at: '2026-12-18T00:00:00Z',
          updated_at: '2026-12-18T00:00:00Z',
        }
        regions = [...regions, created]
        return json(created, 201)
      }
      if (url.includes(`/vault/assets/${IMAGE_ASSET.id}/regions/`) && method === 'DELETE') {
        const rid = url.split('/').pop()!
        regions = regions.filter((r) => r.id !== rid)
        return json({ deleted: true, id: rid })
      }
      if (url.endsWith(`/vault/assets/${IMAGE_ASSET.id}`)) {
        return json(IMAGE_ASSET)
      }
      return json({ items: [] })
    })

    const onClose = vi.fn()
    const onFindSimilarColor = vi.fn()

    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AssetLightbox
          asset={IMAGE_ASSET}
          siblings={[IMAGE_ASSET, SIBLING_ASSET]}
          hasPrev={false}
          hasNext
          readOnly={false}
          onClose={onClose}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          onQuickQA={vi.fn()}
          onUpdated={vi.fn()}
          onDeleted={vi.fn()}
          onFindSimilarColor={onFindSimilarColor}
        />
      </QueryClientProvider>,
    )

    return { calls, onClose, onFindSimilarColor }
  }

  it('toggles Region mode (R) and Pixel Loupe (I), creates a drag-rect region, and exits tool on Escape before closing', async () => {
    const { calls, onClose } = mountLightbox([])

    // Shortcut I toggles Pixel Loupe on image stages
    fireEvent.keyDown(window, { key: 'i' })
    expect(screen.getByTestId('media-stage-image')).toHaveAttribute('data-tool-mode', 'loupe')
    expect(screen.getByTestId('pixel-loupe-overlay')).toBeInTheDocument()

    // First Escape exits active tool mode instead of closing Lightbox
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByTestId('media-stage-image')).toHaveAttribute('data-tool-mode', 'view')
    expect(onClose).not.toHaveBeenCalled()

    // Shortcut R enters Region annotation mode
    fireEvent.keyDown(window, { key: 'r' })
    expect(screen.getByTestId('media-stage-image')).toHaveAttribute('data-tool-mode', 'region')

    const overlay = screen.getByTestId('image-region-overlay')
    overlay.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

    // Drag-rect > 6px creates normalized rect [0.1, 0.2, 0.4, 0.5]
    fireEvent.mouseDown(overlay, { button: 0, clientX: 20, clientY: 20 })
    fireEvent.mouseMove(overlay, { clientX: 100, clientY: 70 })
    fireEvent.mouseUp(overlay)

    expect(screen.getByTestId('region-editor-popover')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('region-input-label'), { target: { value: 'Primary Nav' } })
    fireEvent.change(screen.getByTestId('region-input-tags'), { target: { value: 'nav, header' } })
    fireEvent.change(screen.getByTestId('region-input-note'), { target: { value: 'Hairline border contrast' } })
    fireEvent.click(screen.getByTestId('region-save-btn'))

    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'POST',
        url: `/api/v1/vault/assets/${IMAGE_ASSET.id}/regions`,
        body: expect.objectContaining({
          kind: 'rect',
          x: 0.1,
          y: 0.2,
          w: 0.4,
          h: 0.5,
          label: 'Primary Nav',
          tags: ['nav', 'header'],
          note: 'Hairline border contrast',
        }),
      }),
    )

    expect(await screen.findByTestId('inspector-region-item-reg_new_1')).toBeVisible()
  })

  it('lists regions in AssetInspector with focus, 1-click weft:// copy, and @Agent mention handoff', async () => {
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue()
    const { onClose } = mountLightbox([SAMPLE_REGION])

    const item = await screen.findByTestId('inspector-region-item-reg_cta_01')
    expect(item).toHaveTextContent('Hero CTA')
    expect(item).toHaveTextContent('#cta')

    // Click item focuses region and zooms ImageStage
    fireEvent.click(screen.getByTestId('inspector-region-focus-reg_cta_01'))
    await waitFor(() => {
      expect(screen.getByTestId('region-marker-reg_cta_01')).toHaveAttribute('data-active', 'true')
      expect(screen.getByTestId('image-zoom-readout')).toHaveTextContent(/^\d+%$/)
    })

    // 1-click Copy weft://asset/<id>#region=<rid>
    fireEvent.click(screen.getByTestId('region-copy-ref-reg_cta_01'))
    await waitFor(() =>
      expect(copySpy).toHaveBeenCalledWith('weft://asset/ast_poster_01#region=reg_cta_01'),
    )

    // 1-click @Agent mention handoff
    fireEvent.click(screen.getByTestId('region-mention-agent-reg_cta_01'))
    const state = useUIStore.getState()
    expect(state.floatingComposerOpen).toBe(true)
    expect(state.agentContextPrompt).toContain('@[Hero CTA](weft://asset/ast_poster_01#region=reg_cta_01)')
    // Docked on desktop the Agent composer stays beside the file, so the mention does not close Quick Look
    // (the phone overlay, which covers the composer, still closes: see LightboxDock.test.tsx).
    expect(onClose).not.toHaveBeenCalled()
  })

  it('completes region drag cleanly when mouseup occurs outside image bounds, adapts ink on light swatches, and avoids duplicate swatch toasts', async () => {
    const lightSwatchRegion: AssetRegionDTO = {
      ...SAMPLE_REGION,
      id: 'reg_light_01',
      kind: 'pin',
      x: 0.4,
      y: 0.4,
      w: 0,
      h: 0,
      label: '#F7F5E8',
      color_hex: '#F7F5E8',
    }
    const { calls } = mountLightbox([lightSwatchRegion])

    // Light custom hex uses dark accessible ink (#161513 -> rgb(22, 21, 19)) on both pin and inspector badge
    const pinMarker = await screen.findByTestId('region-marker-reg_light_01')
    expect(pinMarker.style.getPropertyValue('--mark-ink')).toBe('#161513')
    const inspFocus = await screen.findByTestId('inspector-region-focus-reg_light_01')
    expect(inspFocus.querySelector('b')?.style.color).toBe('rgb(22, 21, 19)')

    // Drag outside image bounds and release on window: drag ends cleanly and opens editor with clamped bounds
    fireEvent.keyDown(window, { key: 'r' })
    const overlay = screen.getByTestId('image-region-overlay')
    overlay.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    fireEvent.mouseDown(overlay, { button: 0, clientX: 50, clientY: 50 })
    fireEvent.mouseMove(window, { clientX: 320, clientY: 180 })
    expect(screen.getByTestId('region-draft-rect')).toBeInTheDocument()
    fireEvent.mouseUp(window)
    expect(screen.getByTestId('region-editor-popover')).toBeInTheDocument()
    // The drag is over: the drawn frame stays where it was let go while it is described, wherever the pointer goes.
    const drawn = () => screen.getByTestId('region-draft-rect').getAttribute('style')
    expect(drawn()).toContain('width: 75%')
    fireEvent.mouseMove(window, { clientX: 60, clientY: 60 })
    expect(drawn()).toContain('width: 75%')
    fireEvent.click(screen.getByTestId('region-save-btn'))
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'POST',
        url: `/api/v1/vault/assets/${IMAGE_ASSET.id}/regions`,
        body: expect.objectContaining({ kind: 'rect', x: 0.25, y: 0.5, w: 0.75, h: 0.5 }),
      }),
    )
    await waitFor(() => expect(screen.queryByTestId('region-draft-rect')).toBeNull())

    // Save swatch from Pixel Loupe emits only one swatch toast (not duplicate region.saved + swatchSaved)
    vi.spyOn(host, 'copyText').mockResolvedValue()
    const ctx = makeMockCanvasContext([247, 245, 232, 255])
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)
    const stageImg = within(screen.getByTestId('media-stage-image')).getByAltText(
      IMAGE_ASSET.title,
    ) as HTMLImageElement
    Object.defineProperty(stageImg, 'complete', { value: true, configurable: true })
    Object.defineProperty(stageImg, 'naturalWidth', { value: 200, configurable: true })
    Object.defineProperty(stageImg, 'naturalHeight', { value: 100, configurable: true })
    stageImg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

    useUIStore.setState({ toasts: [] })
    fireEvent.keyDown(window, { key: 'i' })
    const loupe = screen.getByTestId('pixel-loupe-overlay')
    loupe.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    fireEvent.click(loupe, { clientX: 80, clientY: 40 })
    await screen.findByTestId('loupe-save-swatch-btn')
    useUIStore.setState({ toasts: [] })
    fireEvent.click(screen.getByTestId('loupe-save-swatch-btn'))
    await waitFor(() => {
      const titles = useUIStore.getState().toasts.map((t) => t.title)
      expect(titles).toEqual(['Marked #F7F5E8'])
    })
  })
})
