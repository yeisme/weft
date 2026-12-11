import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { FloatingMiniPlayer } from './FloatingMiniPlayer'
import { MusicPage } from './MusicPage'
import { NowPlayingSheet } from './NowPlayingSheet'
import { TRACKS, mockAudioApi } from './musicTestKit'

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('en')
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true })
  useAudioPlayerStore.getState().stopAndClear()
  useUIStore.setState({ selectedAssetIds: [], inspectorOpen: false })
  mockAudioApi()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('M18 Lane 3 Music features', () => {
  it('#17 & #18: renders Listen Now bento stage and artwork track rows', async () => {
    renderWithProviders(<MusicPage />)
    const listenNow = await screen.findByTestId('music-listen-now')
    expect(listenNow).toBeInTheDocument()
    const row = screen.getByTestId(`track-row-${TRACKS[0].asset_id}`)
    expect(row).toHaveTextContent('24-bit / 96 kHz')
  })

  it('#19: never creates AudioContext on mobile viewports', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    const audioCtxSpy = vi.fn()
    vi.stubGlobal('AudioContext', audioCtxSpy)

    renderWithProviders(<NowPlayingSheet />)
    act(() => {
      useAudioPlayerStore.getState().playQueue([TRACKS[0]], 0, false)
      useAudioPlayerStore.getState().openSheet('player')
    })

    expect(screen.getByTestId('audio-spectrum-visualizer')).toBeInTheDocument()
    expect(audioCtxSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('visualizer-mode-toggle'))
    expect(screen.getByTestId('audio-spectrum-visualizer')).toHaveAttribute('data-mode', 'scope')
  })

  it('#20, #21, #44: supports Vinyl tab, FluidPaletteBackdrop when palette exists, and sheet grabber', () => {
    const trackWithPalette = {
      ...TRACKS[0],
      palette: ['#a8482a', '#2f6e73', '#a37812'],
    }
    renderWithProviders(<NowPlayingSheet />)
    act(() => {
      useAudioPlayerStore.getState().playQueue([trackWithPalette], 0, false)
      useAudioPlayerStore.getState().openSheet('player')
    })

    expect(screen.getByTestId('sheet-grabber')).toBeInTheDocument()
    expect(screen.getByTestId('fluid-palette-backdrop')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('sheet-tab-vinyl'))
    expect(screen.getByTestId('vinyl-disc-artwork')).toBeInTheDocument()

    act(() => {
      useAudioPlayerStore.getState().playQueue([{ ...TRACKS[1], palette: [] }], 0, false)
    })
    expect(screen.queryByTestId('fluid-palette-backdrop')).toBeNull()
  })

  it('#23: wires volume slider, sleep timer, and mini lyrics pill on FloatingMiniPlayer', () => {
    renderWithProviders(<FloatingMiniPlayer />)
    act(() => {
      useAudioPlayerStore.getState().playQueue([TRACKS[0], TRACKS[1]], 0, false)
    })

    // Volume popover
    fireEvent.click(screen.getByTestId('mini-player-volume-btn'))
    const slider = screen.getByRole('slider', { name: 'Volume' })
    fireEvent.change(slider, { target: { value: '40' } })
    expect(useAudioPlayerStore.getState().volume).toBeCloseTo(0.4, 2)

    // Sleep timer end of track
    fireEvent.click(screen.getByTestId('sleep-timer-btn'))
    fireEvent.click(screen.getByTestId('sleep-preset-end'))
    expect(useAudioPlayerStore.getState().sleepTimerMode).toBe('end_of_track')

    // Auto-advance pauses at end of track and clears sleep timer
    act(() => {
      useAudioPlayerStore.getState().next(true)
    })
    expect(useAudioPlayerStore.getState().playing).toBe(false)
    expect(useAudioPlayerStore.getState().sleepTimerMode).toBe('off')

    // Mini lyrics pill toggle
    fireEvent.click(screen.getByTestId('mini-lyrics-toggle'))
    expect(screen.getByTestId('mini-lyrics-pill')).toBeInTheDocument()
  })

  it('#24: selects lyric lines and opens LyricPosterModal', async () => {
    mockAudioApi()
    renderWithProviders(<NowPlayingSheet />)
    act(() => {
      useAudioPlayerStore.getState().playQueue([TRACKS[0]], 0, false)
      useAudioPlayerStore.getState().openSheet('lyrics')
    })

    fireEvent.click(screen.getByTestId('select-lyrics-mode-btn'))
    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes.length).toBeGreaterThan(0)
    fireEvent.click(checkboxes[0])

    fireEvent.click(screen.getByTestId('create-lyric-poster-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('lyric-poster-modal')).toBeInTheDocument()
    })
    expect(screen.getByTestId('poster-download-btn')).toBeInTheDocument()
    expect(screen.getByTestId('poster-save-library-btn')).toBeInTheDocument()
  })
})
