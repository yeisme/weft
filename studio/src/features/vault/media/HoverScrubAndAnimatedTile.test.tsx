import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSessionToken } from '../../../api/client'
import type { AssetDTO } from '../../../api/types.gen'
import { setStudioLocale } from '../../../i18n'
import { useAudioPlayerStore } from '../../../state/audioPlayerStore'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { AssetCardPreview } from '../AssetCardPreview'
import { AudioCardPreview } from '../AudioCardPreview'
import { LottieLazyTile, type LottieAnimationLike, type LottieLightPlayer } from './LottieLazyTile'
import {
  isAnimatedSvgMarkup,
  isLottieAnimationData,
  isLottieJsonAsset,
  isSvgAsset,
} from './mediaKind'
import { SandboxedAnimatedSvgTile } from './SandboxedAnimatedSvgTile'
import {
  VIDEO_HOVER_SCRUB_DEBOUNCE_MS,
  VideoHoverScrubPreview,
} from './VideoHoverScrubPreview'

const BASE_ASSET: Omit<AssetDTO, 'id' | 'blob' | 'title'> = {
  blob_sha256: 'c'.repeat(64),
  stage: 'curated',
  rating: 4,
  source_type: 'local',
  rights: 'internal',
  sensitivity: 'normal',
  qa_status: 'approved',
  revision: 1,
  etag: 'W/"1"',
  created_at: '2026-12-18T00:00:00Z',
  updated_at: '2026-12-18T00:00:00Z',
}

const VIDEO_ASSET: AssetDTO = {
  ...BASE_ASSET,
  id: 'ast_vid_scrub',
  title: 'Motion Reel.mp4',
  blob: {
    sha256: 'c'.repeat(64),
    size: 8192,
    mime: 'video/mp4',
    media_kind: 'video',
    width: 1920,
    height: 1080,
    duration_ms: 60_000,
    created_at: '2026-12-18T00:00:00Z',
  },
}

const AUDIO_ASSET: AssetDTO = {
  ...BASE_ASSET,
  id: 'ast_aud_scrub',
  title: 'Tape Loop.wav',
  blob: {
    sha256: 'd'.repeat(64),
    size: 4096,
    mime: 'audio/wav',
    media_kind: 'audio',
    duration_ms: 20_000,
    palette: ['#ab5a4a'],
    created_at: '2026-12-18T00:00:00Z',
  },
}

const SVG_ASSET: AssetDTO = {
  ...BASE_ASSET,
  id: 'ast_svg_anim',
  title: 'Pulse Logo.svg',
  excerpt: '<svg><circle><animate attributeName="r" from="4" to="12" dur="1s" /></circle></svg>',
  blob: {
    sha256: 'e'.repeat(64),
    size: 1024,
    mime: 'image/svg+xml',
    media_kind: 'image',
    width: 400,
    height: 400,
    created_at: '2026-12-18T00:00:00Z',
  },
}

const SCRIPTED_SVG_ASSET: AssetDTO = {
  ...SVG_ASSET,
  id: 'ast_svg_script',
  title: 'Interactive Dial.svg',
  tags: [{ ns: 'tag', value: 'interactive-svg' }],
}

const VALID_LOTTIE_JSON = {
  v: '5.12.2',
  fr: 60,
  ip: 0,
  op: 120,
  w: 256,
  h: 256,
  layers: [{ ind: 1, ty: 4, nm: 'Shape' }],
}

const LOTTIE_ASSET: AssetDTO = {
  ...BASE_ASSET,
  id: 'ast_lottie_01',
  title: 'Button Micro.json',
  excerpt: JSON.stringify(VALID_LOTTIE_JSON),
  blob: {
    sha256: 'f'.repeat(64),
    size: 2048,
    mime: 'application/json',
    media_kind: 'document',
    created_at: '2026-12-18T00:00:00Z',
  },
}

function borderUtilities(el: Element): string[] {
  return [...el.classList].filter((cls) => /^border(-(t|b|l|r|x|y))?$/.test(cls))
}

beforeEach(() => {
  setStudioLocale('en')
  setSessionToken(null)
  useUIStore.setState({ reducedMotion: false, toasts: [] })
  useAudioPlayerStore.setState({ queue: [], currentIndex: -1, playing: false, currentTimeSec: 0, durationSec: 0 })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('mediaKind Wave 4B detectors', () => {
  it('accurately detects animated SVG and Lottie JSON signatures without false positives', () => {
    expect(isSvgAsset(SVG_ASSET)).toBe(true)
    expect(isSvgAsset(VIDEO_ASSET)).toBe(false)
    expect(isAnimatedSvgMarkup('<svg><animate attributeName="opacity" /></svg>')).toBe(true)
    expect(isAnimatedSvgMarkup('<svg><style>@keyframes spin{}</style></svg>')).toBe(true)
    expect(isAnimatedSvgMarkup('<svg><rect width="10" height="10" /></svg>')).toBe(false)

    expect(isLottieAnimationData(VALID_LOTTIE_JSON)).toBe(true)
    expect(isLottieAnimationData({ name: 'pkg', version: '1.0.0' })).toBe(false)
    expect(isLottieJsonAsset(LOTTIE_ASSET)).toBe(true)
    expect(
      isLottieJsonAsset({
        ...LOTTIE_ASSET,
        title: 'truncated.json',
        excerpt: '{"v":"5.9.0","fr":30,"ip":0,"op":60,"layers":[{"ind":1',
      }),
    ).toBe(true)
    expect(
      isLottieJsonAsset({
        ...LOTTIE_ASSET,
        title: 'config.json',
        excerpt: '{"theme":"paper","fps":60}',
      }),
    ).toBe(false)
  })
})

describe('VideoHoverScrubPreview', () => {
  it('debounces 180ms before mounting metadata stream, scrubs video.currentTime, and resets on leave', () => {
    vi.useFakeTimers()
    render(<VideoHoverScrubPreview asset={VIDEO_ASSET} palette={[]} />)

    const tile = screen.getByTestId(`video-scrub-tile-${VIDEO_ASSET.id}`)
    tile.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 120, right: 200, bottom: 120, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

    // Brief hover (< 180ms) must NOT mount <video>
    fireEvent.mouseEnter(tile, { clientX: 40 })
    act(() => {
      vi.advanceTimersByTime(VIDEO_HOVER_SCRUB_DEBOUNCE_MS - 30)
    })
    expect(screen.queryByTestId(`video-scrub-player-${VIDEO_ASSET.id}`)).toBeNull()
    fireEvent.mouseLeave(tile)
    act(() => {
      vi.advanceTimersByTime(VIDEO_HOVER_SCRUB_DEBOUNCE_MS + 50)
    })
    expect(screen.queryByTestId(`video-scrub-player-${VIDEO_ASSET.id}`)).toBeNull()

    // Sustained hover >= 180ms mounts <video preload="metadata">
    fireEvent.mouseEnter(tile, { clientX: 50 })
    act(() => {
      vi.advanceTimersByTime(VIDEO_HOVER_SCRUB_DEBOUNCE_MS)
    })
    const video = screen.getByTestId(`video-scrub-player-${VIDEO_ASSET.id}`) as HTMLVideoElement
    expect(video).toHaveAttribute('preload', 'metadata')
    Object.defineProperty(video, 'duration', { value: 60, configurable: true })
    fireEvent.loadedMetadata(video)

    // Move horizontally to 50% -> currentTime = 30s, timecode = 0:30 / 1:00
    fireEvent.mouseMove(tile, { clientX: 100 })
    expect(video.currentTime).toBeCloseTo(30, 1)
    expect(screen.getByTestId(`video-scrub-timecode-${VIDEO_ASSET.id}`)).toHaveTextContent('0:30 / 1:00')
    expect(screen.getByTestId(`video-scrub-fill-${VIDEO_ASSET.id}`)).toHaveStyle({ width: '50%' })

    // Mouse leave unmounts player cleanly
    fireEvent.mouseLeave(tile)
    expect(screen.queryByTestId(`video-scrub-player-${VIDEO_ASSET.id}`)).toBeNull()
  })
})

describe('AudioCardPreview waveform scrub', () => {
  it('shows hover timecode and seeks on pointer drag with drag-suppression attribute', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ tracks: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    )
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <AudioCardPreview asset={AUDIO_ASSET} stageColor="#ab5a4a" topTags={['loop']} cardScale="md" />
      </QueryClientProvider>,
    )

    const wave = screen.getByTestId(`audio-tile-wave-${AUDIO_ASSET.id}`)
    expect(wave).toHaveAttribute('data-weft-no-drag', 'true')
    wave.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 36, right: 200, bottom: 36, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

    fireEvent.pointerMove(wave, { clientX: 100 })
    expect(screen.getByTestId(`audio-scrub-time-${AUDIO_ASSET.id}`)).toHaveTextContent('0:10')

    fireEvent.pointerDown(wave, { button: 0, pointerId: 1, clientX: 150 })
    expect(useAudioPlayerStore.getState().currentTrack()?.asset_id).toBe(AUDIO_ASSET.id)
    expect(useAudioPlayerStore.getState().currentTimeSec).toBeCloseTo(15, 1)

    fireEvent.pointerMove(wave, { pointerId: 1, clientX: 50 })
    expect(useAudioPlayerStore.getState().currentTimeSec).toBeCloseTo(5, 1)
    fireEvent.pointerUp(wave, { pointerId: 1, clientX: 50 })
  })
})

describe('SandboxedAnimatedSvgTile', () => {
  it('activates only in viewport + hover, enforces zero allow-same-origin in iframe mode, and honors reducedMotion', () => {
    let observerCb: IntersectionObserverCallback | null = null
    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        observerCb = cb
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)

    const { rerender } = render(<SandboxedAnimatedSvgTile asset={SVG_ASSET} palette={[]} />)
    const tile = screen.getByTestId(`animated-svg-tile-${SVG_ASSET.id}`)

    // Offscreen hover must not animate
    fireEvent.mouseEnter(tile)
    expect(tile).toHaveAttribute('data-svg-playing', 'false')

    // Entering viewport activates live <img> SVG animation (zero script execution)
    act(() => {
      observerCb?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    })
    expect(tile).toHaveAttribute('data-svg-playing', 'true')
    expect(screen.getByTestId(`animated-svg-live-${SVG_ASSET.id}`)).toBeInTheDocument()

    // Clicking Pause while hovered actually pauses playback, and clicking Play resumes
    fireEvent.click(screen.getByTestId(`svg-play-toggle-${SVG_ASSET.id}`))
    expect(tile).toHaveAttribute('data-svg-playing', 'false')
    fireEvent.click(screen.getByTestId(`svg-play-toggle-${SVG_ASSET.id}`))
    expect(tile).toHaveAttribute('data-svg-playing', 'true')
    // Pause again and leave -> pause override clears on mouseleave so next hover plays
    fireEvent.click(screen.getByTestId(`svg-play-toggle-${SVG_ASSET.id}`))
    expect(tile).toHaveAttribute('data-svg-playing', 'false')
    fireEvent.mouseLeave(tile)
    fireEvent.mouseEnter(tile)
    expect(tile).toHaveAttribute('data-svg-playing', 'true')

    // Leaving stops animation
    fireEvent.mouseLeave(tile)
    expect(tile).toHaveAttribute('data-svg-playing', 'false')

    // Reduced motion disables hover autoplay; manual Play button activates playback
    act(() => {
      useUIStore.setState({ reducedMotion: true })
    })
    rerender(<SandboxedAnimatedSvgTile asset={SCRIPTED_SVG_ASSET} palette={[]} />)
    const scriptedTile = screen.getByTestId(`animated-svg-tile-${SCRIPTED_SVG_ASSET.id}`)
    fireEvent.mouseEnter(scriptedTile)
    expect(scriptedTile).toHaveAttribute('data-svg-playing', 'false')

    fireEvent.click(screen.getByTestId(`svg-play-toggle-${SCRIPTED_SVG_ASSET.id}`))
    const iframe = screen.getByTestId(`animated-svg-iframe-${SCRIPTED_SVG_ASSET.id}`)
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe.getAttribute('referrerpolicy')).toBe('no-referrer')

    vi.unstubAllGlobals()
  })
})

describe('LottieLazyTile & AssetCardPreview routing', () => {
  it('lazily loads player only on hover, sends auth headers, resets to frame 0 on leave, and honors reducedMotion', async () => {
    setSessionToken('wft_test_session')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify(VALID_LOTTIE_JSON), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    )

    const animMock: LottieAnimationLike = {
      play: vi.fn(),
      pause: vi.fn(),
      goToAndStop: vi.fn(),
      destroy: vi.fn(),
    }
    const loadAnimation = vi.fn().mockReturnValue(animMock)
    const playerLoader = vi.fn<() => Promise<LottieLightPlayer>>().mockResolvedValue({ loadAnimation })

    const { unmount } = render(
      <LottieLazyTile asset={LOTTIE_ASSET} topTags={['motion']} playerLoader={playerLoader} />,
    )

    // Idle state never loads lottie_light or fetches blob
    expect(playerLoader).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()

    const tile = screen.getByTestId(`lottie-lazy-tile-${LOTTIE_ASSET.id}`)
    fireEvent.mouseEnter(tile)

    await waitFor(() => expect(loadAnimation).toHaveBeenCalledTimes(1))
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/v1/vault/assets/${LOTTIE_ASSET.id}/content?variant=original`,
      expect.objectContaining({
        credentials: 'same-origin',
        headers: expect.objectContaining({ 'X-Weft-Token': 'wft_test_session' }),
      }),
    )

    // Clicking Pause while hovered actually pauses Lottie playback (resets to frame 0)
    fireEvent.click(screen.getByTestId(`lottie-play-toggle-${LOTTIE_ASSET.id}`))
    expect(tile).toHaveAttribute('data-lottie-playing', 'false')
    expect(animMock.goToAndStop).toHaveBeenCalledWith(0, true)

    // Leave clears temporary pause override; re-hover resumes via play() without re-loading
    fireEvent.mouseLeave(tile)
    fireEvent.mouseEnter(tile)
    expect(tile).toHaveAttribute('data-lottie-playing', 'true')
    expect(animMock.play).toHaveBeenCalledTimes(1)
    expect(playerLoader).toHaveBeenCalledTimes(1)

    unmount()
    expect(animMock.destroy).toHaveBeenCalledTimes(1)

    // Reduced motion blocks hover autoplay until manual Play click
    useUIStore.setState({ reducedMotion: true })
    playerLoader.mockClear()
    render(<LottieLazyTile asset={LOTTIE_ASSET} playerLoader={playerLoader} />)
    const rmTile = screen.getByTestId(`lottie-lazy-tile-${LOTTIE_ASSET.id}`)
    fireEvent.mouseEnter(rmTile)
    expect(playerLoader).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId(`lottie-play-toggle-${LOTTIE_ASSET.id}`))
    await waitFor(() => expect(playerLoader).toHaveBeenCalledTimes(1))
  })

  it('routes Video, SVG, and Lottie assets through AssetCardPreview with zero inner borders (L1)', () => {
    for (const [asset, expectedTestId] of [
      [VIDEO_ASSET, `video-scrub-tile-${VIDEO_ASSET.id}`],
      [SVG_ASSET, `animated-svg-tile-${SVG_ASSET.id}`],
      [LOTTIE_ASSET, `lottie-lazy-tile-${LOTTIE_ASSET.id}`],
    ] as const) {
      const { container, unmount } = render(
        <QueryClientProvider client={createStudioQueryClient()}>
          <AssetCardPreview asset={asset} />
        </QueryClientProvider>,
      )
      expect(screen.getByTestId(expectedTestId)).toBeInTheDocument()
      for (const el of Array.from(container.querySelectorAll('*'))) {
        if (el.closest('button, a, input, textarea, select, [role="slider"]')) continue
        expect(borderUtilities(el), `<${el.tagName.toLowerCase()} class="${el.className}">`).toEqual([])
      }
      unmount()
    }
  })
})
