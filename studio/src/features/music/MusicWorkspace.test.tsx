import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useRef, type ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { StudioRoutes } from '../../app/AppRoutes'
import { MobileBottomNav } from '../../app/MobileBottomNav'
import { useGlobalUndoRedo } from '../../app/useGlobalUndoRedo'
import { Modal } from '../../components/ui/Modal'
import { ToastViewport } from '../../components/ui/Toast'
import { setStudioLocale } from '../../i18n'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { AudioObject } from '../vault/objects/sounds'
import { AudioSpectrumCanvas } from './AudioSpectrumCanvas'
import { FloatingMiniPlayer } from './FloatingMiniPlayer'
import { GlobalAudioEngine } from './GlobalAudioEngine'
import {
  LIBRARY,
  LRC,
  Music,
  TRACKS,
  installMatchMedia,
  installMediaStub,
  mockAudioApi,
  onTrack,
  renderMusic,
  resetWorld,
  zIndexOf,
  type ApiCall,
} from './musicTestKit'
import { MusicPage } from './MusicPage'
import { NowPlayingSheet } from './NowPlayingSheet'
import { SyncedLyricsView } from './SyncedLyricsView'
import { WavyAudioScrubber, buildWavePath } from './WavyAudioScrubber'

const player = () => useAudioPlayerStore.getState()
const queueIds = () => player().queue.map((track) => track.asset_id)
const rowIds = () => screen.getAllByTestId(/^track-row-/).map((row) => row.dataset.testid)
const toastTitles = () => useUIStore.getState().toasts.map((toast) => toast.title)

beforeEach(() => {
  resetWorld()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'matchMedia')
  document.body.style.overflow = ''
})

describe('the music page', () => {
  it('has songs, albums, people and every playlist in the side bar, and one name for the page', async () => {
    mockAudioApi()
    renderMusic(<Music />)

    await waitFor(() => expect(screen.getByTestId('music-rail-songs')).toHaveTextContent(/Songs\s*5/))
    expect(screen.getByTestId('music-rail-albums')).toHaveTextContent(/Albums\s*2/)
    expect(screen.getByTestId('music-rail-artists')).toHaveTextContent(/Artists\s*2/)
    expect(screen.getByTestId('music-rail-pl_1')).toHaveTextContent(/Late Night\s*2/)
    expect(screen.getByTestId('music-rail-songs')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { level: 1, name: /Songs/ })).toBeInTheDocument()
  })

  it('never renders a native <select>', async () => {
    mockAudioApi()
    const { container } = renderMusic(<Music />)
    await screen.findByTestId('track-row-trk_1')
    fireEvent.click(screen.getByTestId('music-new-playlist'))
    await screen.findByTestId('playlist-form')
    expect(container.ownerDocument.querySelector('select')).toBeNull()
  })

  it('Shuffle starts the whole library shuffled', async () => {
    mockAudioApi()
    renderMusic(<Music />)
    fireEvent.click(await screen.findByTestId('music-shuffle'))

    expect(queueIds()).toEqual(TRACKS.map((track) => track.asset_id))
    expect(player().shuffle).toBe(true)
    expect(player().playing).toBe(true)
  })

  it('Hi-Res narrows songs, albums and the shuffled queue alike', async () => {
    mockAudioApi()
    renderMusic(<Music />)
    const toggle = await screen.findByTestId('music-hires-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle).toHaveTextContent('Hi-Res2')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(rowIds()).toEqual(['track-row-trk_1', 'track-row-trk_3'])
    fireEvent.click(screen.getByTestId('music-shuffle'))
    expect(queueIds()).toEqual(['trk_1', 'trk_3'])

    fireEvent.click(screen.getByTestId('music-rail-albums'))
    expect(await screen.findByTestId('music-card-alb_1')).toBeInTheDocument()
    expect(screen.queryByTestId('music-card-alb_2')).toBeNull()
  })

  it('finds songs by title, artist or album while somebody types', async () => {
    mockAudioApi()
    renderMusic(<Music />)
    fireEvent.change(await screen.findByTestId('music-search'), { target: { value: 'low tide' } })
    expect(rowIds()).toEqual(['track-row-trk_2'])
    fireEvent.change(screen.getByTestId('music-search'), { target: { value: 'nobody plays this' } })
    fireEvent.click(within(screen.getByTestId('music-no-match')).getByRole('button'))
    expect(rowIds()).toHaveLength(5)
  })

  it('hangs albums as covers with their names under them, and nothing written on the picture', async () => {
    mockAudioApi()
    renderMusic(<Music />)
    fireEvent.click(await screen.findByTestId('music-rail-albums'))

    const wall = await screen.findByTestId('music-card-grid')
    expect(wall).toHaveClass('weft-wall')
    expect(screen.getByTestId('location')).toHaveTextContent('/music?tab=albums')
    const [first, second] = within(wall).getAllByRole('article')
    expect(within(first).getByTestId('music-card-alb_1')).toHaveTextContent('Night Signals')
    expect(first).toHaveTextContent('Aurora Vale · 2024 · Hi-Res')
    expect(second).not.toHaveTextContent('Hi-Res')
    expect(first.querySelector('.weft-plate-face')).toHaveTextContent('')

    fireEvent.click(within(first).getByRole('button', { name: 'Play Night Signals' }))
    expect(queueIds()).toEqual(['trk_1', 'trk_2', 'trk_3'])
  })

  it('opens a record: its cover and facts beside its songs, disc by disc', async () => {
    mockAudioApi()
    renderMusic(<Music />)
    fireEvent.click(await screen.findByTestId('music-rail-albums'))
    fireEvent.click(await screen.findByTestId('music-card-alb_1'))

    const detail = await screen.findByTestId('music-detail')
    expect(screen.getByTestId('location')).toHaveTextContent('/music?tab=albums&item=alb_1')
    expect(screen.getByRole('heading', { level: 1, name: /Night Signals/ })).toBeInTheDocument()
    for (const fact of ['Aurora Vale', '2024', '3 tracks · 10 min']) expect(within(detail).getAllByText(fact).length).toBeGreaterThan(0)

    expect(screen.getByTestId('disc-group-1')).toHaveTextContent('Disc 1')
    expect(screen.getByTestId('disc-group-2')).toHaveTextContent('Disc 2')
    expect(within(screen.getByTestId('disc-group-2')).getByText('Paper Lanterns')).toBeInTheDocument()
    expect(within(screen.getByTestId('disc-group-1')).queryByText('Paper Lanterns')).toBeNull()

    fireEvent.click(screen.getByTestId('hero-play'))
    expect(queueIds()).toEqual(['trk_1', 'trk_2', 'trk_3'])
    expect(player().currentTrack()?.asset_id).toBe('trk_1')
    expect(player().shuffle).toBe(false)

    fireEvent.click(screen.getByTestId('hero-shuffle'))
    expect(player().shuffle).toBe(true)
  })

  it('back closes the detail through history, and a deep link falls back to the list', async () => {
    mockAudioApi()
    renderMusic(<Music />)
    fireEvent.click(await screen.findByTestId('music-rail-albums'))
    fireEvent.click(await screen.findByTestId('music-card-alb_2'))
    await screen.findByTestId('music-detail')

    fireEvent.click(screen.getByTestId('page-step-music'))
    await screen.findByTestId('music-card-grid')
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/music\?tab=albums$/)

    cleanup()
    mockAudioApi()
    renderMusic(<Music />, { route: '/music?tab=albums&item=alb_2' })
    expect(await screen.findByRole('heading', { level: 1, name: /Field Notes/ })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('page-step-music'))
    await screen.findByTestId('music-card-grid')
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/music\?tab=albums$/)
  })

  it('keeps playlist order (not library order) and offers edit / delete only for playlists', async () => {
    mockAudioApi()
    renderMusic(<Music />, { route: '/music?tab=playlists&item=pl_1' })
    await screen.findByRole('heading', { level: 1, name: /Late Night/ })
    expect(rowIds()).toEqual(['track-row-trk_3', 'track-row-trk_1'])
    expect(screen.getByText('After-hours rotation')).toBeInTheDocument()
    expect(screen.getByText('2 tracks · 7 min')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('page-title-menu'))
    const menu = await screen.findByTestId('page-title-menu-items')
    for (const id of ['play-next', 'add-queue', 'edit-playlist', 'delete-playlist']) {
      expect(within(menu).getByTestId(`context-menu-item-${id}`)).toBeInTheDocument()
    }

    cleanup()
    mockAudioApi()
    renderMusic(<Music />, { route: '/music?tab=albums&item=alb_1' })
    await screen.findByTestId('music-detail')
    fireEvent.click(screen.getByTestId('page-title-menu'))
    const albumMenu = await screen.findByTestId('page-title-menu-items')
    expect(within(albumMenu).queryByTestId('context-menu-item-edit-playlist')).toBeNull()
    expect(within(albumMenu).queryByTestId('context-menu-item-delete-playlist')).toBeNull()
  })

  it('"Play next" slots the whole album behind the current track', async () => {
    mockAudioApi()
    renderMusic(<Music />, { route: '/music?tab=albums&item=alb_1' })
    await screen.findByTestId('music-detail')
    act(() => player().playQueue([TRACKS[3], TRACKS[4]], 0, false))

    fireEvent.click(screen.getByTestId('page-title-menu'))
    fireEvent.click(await screen.findByTestId('context-menu-item-play-next'))

    expect(queueIds()).toEqual(['trk_4', 'trk_1', 'trk_2', 'trk_3', 'trk_5'])
    expect(player().currentTrack()?.asset_id).toBe('trk_4')
    expect(toastTitles()).toContain('Will play next')
  })

  it('shows loading, error (with retry) and empty states', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(() => undefined))
    renderMusic(<Music />)
    expect(await screen.findByTestId('music-loading')).toBeInTheDocument()

    cleanup()
    vi.restoreAllMocks()
    let attempts = 0
    mockAudioApi({
      override: (call) => {
        if (call.url !== '/api/v1/audio/library') return undefined
        attempts += 1
        return attempts === 1 ? new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } }) : undefined
      },
    })
    renderMusic(<Music />)
    expect(await screen.findByTestId('music-error')).toHaveTextContent('Music library is unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByTestId('track-row-trk_1')).toBeInTheDocument()

    cleanup()
    vi.restoreAllMocks()
    mockAudioApi({ library: { ...LIBRARY, tracks: [], albums: [], artists: [], playlists: [], hires_count: 0 } })
    renderMusic(<Music />)
    expect(await screen.findByTestId('music-empty')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open Library' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/library?q=type%3Aaudio')
  })

  it('reports a stale deep link instead of an empty record', async () => {
    mockAudioApi()
    renderMusic(<Music />, { route: '/music?tab=albums&item=gone' })
    expect(await screen.findByTestId('music-not-found')).toHaveTextContent('no longer in your library')
  })
})

describe('the table of songs', () => {
  it('shows the format, the length and which device has it', async () => {
    mockAudioApi()
    renderMusic(<MusicPage />)
    const row = await screen.findByTestId('track-row-trk_1')

    expect(within(row).getByText('Hi-Res · 24-bit / 96 kHz')).toBeInTheDocument()
    expect(within(row).getByText('3:20')).toBeInTheDocument()
    expect(within(row).getByTestId('sync-indicator')).toHaveTextContent('Synced to DESKTOP')

    const plain = screen.getByTestId('track-row-trk_2')
    expect(plain).not.toHaveTextContent('Hi-Res')
    expect(within(plain).queryByTestId('sync-indicator')).toBeNull()
  })

  it('localises the sync indicator (同步于 DESKTOP)', async () => {
    setStudioLocale('zh-CN')
    mockAudioApi()
    renderMusic(<MusicPage />)
    const row = await screen.findByTestId('track-row-trk_1')
    expect(within(row).getByTestId('sync-indicator')).toHaveTextContent('同步于 DESKTOP')
  })

  it('plays a row, animates the equalizer, and toggles (not restarts) on the active row', async () => {
    mockAudioApi()
    renderMusic(<MusicPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Play Glass Harbor' }))

    expect(player().currentTrack()?.asset_id).toBe('trk_1')
    expect(queueIds()).toEqual(TRACKS.map((track) => track.asset_id))
    expect(player().playing).toBe(true)
    const row = screen.getByTestId('track-row-trk_1')
    expect(row).toHaveAttribute('data-active', 'true')
    expect(row.querySelector('.music-equalizer')).toHaveAttribute('data-playing', 'true')

    act(() => player().setTime(42))
    fireEvent.click(screen.getByRole('button', { name: 'Pause Glass Harbor' }))
    expect(player().playing).toBe(false)
    expect(player().currentTimeSec).toBe(42)
    expect(row.querySelector('.music-equalizer')).toHaveAttribute('data-playing', 'false')
  })

  it('adds to queue (and says so when it is already queued) and inspects in the Library', async () => {
    mockAudioApi()
    renderMusic(<MusicPage />)
    await screen.findByTestId('track-row-trk_2')
    act(() => player().playQueue([TRACKS[3]], 0, false))

    await onTrack('Low Tide Radio', 'Add to queue')
    expect(queueIds()).toEqual(['trk_4', 'trk_2'])
    expect(toastTitles()).toContain('Added to queue')

    await onTrack('Low Tide Radio', 'Add to queue')
    expect(queueIds()).toEqual(['trk_4', 'trk_2'])
    expect(toastTitles()).toContain('Already in the queue')

    await onTrack('Glass Harbor', 'Show in the library')
    expect(screen.getByTestId('location')).toHaveTextContent('/library?asset=trk_1')
  })

  it('on a phone, what can be done with a song is in a sheet from below', async () => {
    installMatchMedia(true)
    mockAudioApi()
    renderMusic(<MusicPage />)
    await screen.findByTestId('track-row-trk_2')
    act(() => player().playQueue([TRACKS[3]], 0, false))
    fireEvent.click(screen.getByRole('button', { name: 'Track actions: Low Tide Radio' }))
    const sheet = await screen.findByTestId('track-actions-sheet')
    expect(sheet).toHaveAttribute('aria-modal', 'true')
    expect(zIndexOf(sheet.parentElement as HTMLElement)).toBe(72)

    fireEvent.click(within(sheet).getByTestId('track-action-next'))
    expect(queueIds()).toEqual(['trk_4', 'trk_2'])
    expect(screen.queryByTestId('track-actions-sheet')).toBeNull()
  })
})

describe('FloatingMiniPlayer', () => {
  const renderPlayer = (props: { liftForAgentBar?: boolean; anchorLeft?: boolean } = {}) =>
    renderMusic(
      <div className="relative h-96">
        <FloatingMiniPlayer {...props} />
      </div>,
    )

  it('renders nothing until something is queued', () => {
    renderPlayer()
    expect(screen.queryByTestId('floating-mini-player')).toBeNull()
  })

  it('is a capsule with a radial progress ring, title and artist · device subtitle', () => {
    renderPlayer()
    act(() => {
      player().playQueue([TRACKS[0]], 0, false)
      player().setTime(100, 200)
    })

    const capsule = screen.getByTestId('floating-mini-player')
    expect(capsule).toHaveTextContent('Glass Harbor')
    expect(capsule).toHaveTextContent('Aurora Vale · DESKTOP')
    expect(capsule.className).toContain('rounded-full')
    // At 320px six 44px targets and five 8px gaps leave 16px for all outer spacing.
    expect(capsule).toHaveClass('max-[344px]:inset-x-1', 'max-[344px]:px-0.5', 'gap-2')
    expect(screen.getByTestId('mini-player-track')).toHaveClass('max-md:!min-w-11', 'min-h-11')
    expect(screen.getByRole('progressbar').closest('button')).toHaveClass('max-[344px]:size-11')
    expect(screen.getByTestId('mini-player-ring')).toHaveAttribute('stroke-dasharray', '50.00 100')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
    expect(capsule.style.getPropertyValue('--music-accent')).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('says only who it is by where the song is synced nowhere', () => {
    renderPlayer()
    act(() => player().playQueue([{ ...TRACKS[0], synced_devices: [] }], 0, false))
    expect(screen.getByTestId('mini-player-track-artist').textContent).toBe('Aurora Vale')
  })

  it('drives play / pause / next and opens the sheet on the Queue and Lyrics tabs', () => {
    renderPlayer()
    act(() => player().playQueue([TRACKS[0], TRACKS[1]], 0, false))

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    expect(player().playing).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(player().playing).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Queue' }))
    expect(player().sheetOpen).toBe(true)
    expect(player().sheetTab).toBe('queue')

    act(() => player().closeSheet())
    fireEvent.click(screen.getByRole('button', { name: 'Lyrics' }))
    expect(player().sheetTab).toBe('lyrics')

    act(() => player().closeSheet())
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(player().currentTrack()?.asset_id).toBe('trk_2')
    expect(screen.queryByRole('button', { name: 'Lyrics' })).toBeNull()
  })

  it('steps aside while the full sheet is open', () => {
    renderPlayer()
    act(() => player().playQueue([TRACKS[0]], 0, false))
    expect(screen.getByTestId('floating-mini-player')).toBeInTheDocument()
    act(() => player().openSheet('player'))
    expect(screen.queryByTestId('floating-mini-player')).toBeNull()
  })

  it('lifts above the agent bar only when asked to', () => {
    const { unmount } = renderPlayer({ liftForAgentBar: true })
    act(() => player().playQueue([TRACKS[0]], 0, false))
    expect(screen.getByTestId('floating-mini-player').className).toContain('bottom-[4.5rem]')
    unmount()
    renderPlayer({ liftForAgentBar: false })
    expect(screen.getByTestId('floating-mini-player').className).toContain('bottom-3')
  })

  it('keeps 504px capsule + 100px title floor so track title & all 8 actions (incl. close) stay inside the pill', () => {
    installMediaStub()
    const { unmount } = renderPlayer({ anchorLeft: true })
    act(() => player().playQueue([TRACKS[0]], 0, false))

    const capsule = screen.getByTestId('floating-mini-player')
    const cls = capsule.className.split(/\s+/)
    // Wide enough to house 52px artwork + 100px title + 8 actions without overflowing × outside the capsule.
    expect(cls).toContain('md:w-[504px]')
    expect(cls).toContain('md:gap-0.5')
    expect(cls).not.toContain('md:w-[400px]')
    expect(cls).toContain('md:left-4')
    expect(cls).toContain('md:right-auto')

    // The title button floors at 100px so it can never be squeezed to a single glyph.
    const trackBtn = screen.getByTestId('mini-player-track')
    const btnCls = trackBtn.className.split(/\s+/)
    expect(btnCls).toContain('min-w-[100px]')
    expect(btnCls).not.toContain('min-w-0')
    expect(btnCls).toContain('flex-1')

    // Title & artist stay fully present as text, both truncating rather than wrapping.
    expect(screen.getByTestId('mini-player-track-title')).toHaveTextContent('Glass Harbor')
    expect(screen.getByTestId('mini-player-track-artist')).toHaveTextContent('Aurora Vale · DESKTOP')
    expect(screen.getByTestId('mini-player-track-title').className).toContain('truncate')
    expect(screen.getByTestId('mini-player-track-artist').className).toContain('truncate')

    // All 8 actions are still mounted alongside the 100px title floor (none hidden to make room).
    expect(screen.getByRole('button', { name: 'Queue' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()
    expect(screen.getByTestId('mini-player-close')).toBeInTheDocument()

    // Clicking the title still opens the full player sheet.
    fireEvent.click(trackBtn)
    expect(player().sheetOpen).toBe(true)
    expect(screen.queryByTestId('floating-mini-player')).toBeNull()

    // Default (right-anchored) capsule also uses 504px so × close never overflows off-screen.
    unmount()
    act(() => player().closeSheet())
    renderPlayer()
    act(() => player().playQueue([TRACKS[0]], 0, false))
    const right = screen.getByTestId('floating-mini-player').className.split(/\s+/)
    expect(right).toContain('md:w-[504px]')
    expect(right).toContain('md:right-4')
    expect(right).not.toContain('md:left-4')
  })

  it('keeps the stacking contract: nav 50 < mini-player 55 < sheet 72 < Modal 75 < toasts 85', () => {
    renderMusic(
      <>
        <MobileBottomNav />
        <div className="relative">
          <FloatingMiniPlayer />
        </div>
        <NowPlayingSheet />
        <Modal open onClose={() => undefined} title="Probe modal">
          body
        </Modal>
        <ToastViewport />
      </>,
    )
    act(() => {
      player().playQueue([TRACKS[0]], 0, false)
      useUIStore.getState().pushToast({ tone: 'info', title: 'probe toast' })
    })

    const nav = zIndexOf(screen.getByTestId('mobile-bottom-nav'))
    const mini = zIndexOf(screen.getByTestId('floating-mini-player'))
    const backdrop = screen.getByText('Probe modal').closest('[role="dialog"]')?.parentElement
    expect(backdrop).toHaveClass('z-[var(--z-modal)]')
    const modal = zIndexOf(backdrop as HTMLElement)
    const toasts = zIndexOf(document.querySelector('[aria-live="polite"]') as Element)

    act(() => player().openSheet('player'))
    const sheet = zIndexOf(screen.getByTestId('now-playing-sheet'))

    expect([nav, mini, sheet, modal, toasts]).toEqual([50, 55, 72, 75, 85])
  })
})

describe('NowPlayingSheet', () => {
  it('allows a full 8px between the mobile header targets and the sticky lyric controls', () => {
    const phoneRules = (file: string) => readFileSync(`src/features/music/${file}.css`, 'utf8')
      .split('@media (max-width: 767px)')[1].split('\n  }')[0]
    // The shared tabs normally overhang their row to meet the page rule.
    expect(phoneRules('musicCraft')).toMatch(/\.weft-player-head \.weft-tabs \{[^}]*margin-bottom: 0;/)
    expect(phoneRules('lyrics')).toMatch(/\.weft-lyric-tools > div \{[^}]*top: 8px;/)
  })

  const openSheet = (tab: 'player' | 'lyrics' | 'queue' = 'player') =>
    act(() => {
      player().playQueue([TRACKS[0], TRACKS[1]], 0, false)
      player().openSheet(tab)
    })

  it('is a full-screen, cover-tinted sheet dialog that locks scroll and takes focus', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet()

    const sheet = screen.getByTestId('now-playing-sheet')
    expect(sheet).toHaveAttribute('role', 'dialog')
    expect(sheet).toHaveAttribute('aria-modal', 'true')
    expect(zIndexOf(sheet)).toBe(72)
    expect(sheet.className).toContain('inset-0')
    expect(sheet.className).toContain('music-tonal-sheet')
    expect(sheet.style.getPropertyValue('--music-accent')).toMatch(/^#[0-9a-f]{6}$/)
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.activeElement).toBe(sheet)

    act(() => player().closeSheet())
    expect(document.body.style.overflow).toBe('')
  })

  it('dismisses when clicking now-playing-close without pointer capture hijacking', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet()

    const closeBtn = screen.getByTestId('now-playing-close')
    const sheet = screen.getByTestId('now-playing-sheet')
    const captureSpy = vi.fn()
    sheet.setPointerCapture = captureSpy

    fireEvent.pointerDown(closeBtn, { pointerId: 1, clientY: 40 })
    expect(captureSpy).not.toHaveBeenCalled()
    fireEvent.pointerUp(closeBtn, { pointerId: 1, clientY: 40 })
    fireEvent.click(closeBtn)

    expect(player().sheetOpen).toBe(false)
    expect(screen.queryByTestId('now-playing-sheet')).toBeNull()
  })

  it('switches between Player, Lyrics and Queue views with a full-width close pill', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet()
    expect(screen.getByTestId('now-playing-artwork')).toBeInTheDocument()
    expect(screen.queryByTestId('now-playing-close-pill')).toBeNull()

    fireEvent.click(screen.getByTestId('sheet-tab-lyrics'))
    expect(screen.getByTestId('now-playing-sheet')).toHaveAttribute('data-tab', 'lyrics')
    expect(screen.getByTestId('synced-lyrics')).toBeInTheDocument()
    const pill = screen.getByTestId('now-playing-close-pill')
    expect(pill).toHaveTextContent('× Close lyrics')
    expect(pill.className).toContain('w-full')
    expect(pill.className).toContain('rounded-full')
    fireEvent.click(pill)
    expect(player().sheetTab).toBe('player')

    fireEvent.click(screen.getByTestId('sheet-tab-queue'))
    expect(screen.getByTestId('now-playing-close-pill')).toHaveTextContent('× Close queue')
  })

  it('dismisses the timer before the player and returns keyboard focus to its button', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet('lyrics')
    const trigger = screen.getByTestId('sleep-timer-btn')
    fireEvent.click(trigger)
    fireEvent.keyDown(screen.getByTestId('sleep-preset-15m'), { key: 'Escape' })
    expect(screen.queryByTestId('sleep-timer-popover')).toBeNull()
    expect(trigger).toHaveFocus()
    expect(screen.getByTestId('now-playing-sheet')).toBeInTheDocument()
  })

  it('localises the lyrics close pill (× 关闭歌词)', () => {
    setStudioLocale('zh-CN')
    renderMusic(<NowPlayingSheet />)
    openSheet('lyrics')
    expect(screen.getByTestId('now-playing-close-pill')).toHaveTextContent('× 关闭歌词')
  })

  it('ends searching and choosing lines on Escape before it closes the player', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet('lyrics')
    const escape = (element: Element) => fireEvent.keyDown(element, { key: 'Escape' })

    fireEvent.click(screen.getByTestId('lyrics-search-btn'))
    fireEvent.keyDown(screen.getByTestId('lyrics-filter-input'), { key: 'Escape', isComposing: true })
    fireEvent.keyDown(screen.getByTestId('lyrics-filter-input'), { key: 'Escape', keyCode: 229 })
    expect(screen.getByTestId('lyrics-filter-input')).toBeInTheDocument()
    escape(screen.getByTestId('lyrics-filter-input'))
    expect(screen.queryByTestId('lyrics-filter-input')).toBeNull()
    expect(player().sheetOpen).toBe(true)

    fireEvent.click(screen.getByTestId('select-lyrics-mode-btn'))
    const lines = screen.getAllByRole('checkbox')
    fireEvent.click(lines[0])
    escape(lines[0])
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(player().sheetOpen).toBe(true)

    // With nothing left to end, it is the player's own key again.
    escape(screen.getByTestId('lyrics-search-btn'))
    expect(player().sheetOpen).toBe(false)
  })

  it('closes just the poster when focus leaves a busy control, keeping the player and its selection', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet('lyrics')
    fireEvent.click(screen.getByTestId('select-lyrics-mode-btn'))
    const line = screen.getAllByRole('checkbox')[0]
    fireEvent.click(line)
    const opener = screen.getByTestId('create-lyric-poster-btn')
    opener.focus()
    fireEvent.click(opener)
    expect(screen.getByTestId('lyric-poster-modal')).toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByTestId('lyric-poster-modal')).toBeNull()
    expect(player().sheetOpen).toBe(true)
    expect(line).toHaveAttribute('aria-checked', 'true')
    expect(opener).toHaveFocus()
  })

  it('takes four lines for a poster and no fifth', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet('lyrics')
    fireEvent.click(screen.getByTestId('select-lyrics-mode-btn'))
    expect(screen.getByTestId('create-lyric-poster-btn')).toBeDisabled()
    const lines = screen.getAllByRole('checkbox')
    for (const line of lines.slice(0, 5)) fireEvent.click(line)
    expect(lines.filter((line) => line.getAttribute('aria-checked') === 'true')).toHaveLength(4)
    expect(lines[4]).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('now-playing-sheet')).toHaveTextContent('4/4 selected')

    fireEvent.click(lines[0])
    expect(lines[4]).not.toHaveAttribute('aria-disabled')
  })

  it('highlights the active lyric, and tapping any line seeks straight to it', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet('lyrics')
    act(() => player().setTime(12))

    expect(screen.getByRole('button', { name: /Second line/ })).toHaveAttribute('aria-current', 'true')
    fireEvent.click(screen.getByRole('button', { name: /Fourth line/ }))
    expect(player().currentTimeSec).toBe(20)
    expect(player().pendingSeekSec).toBe(20)
  })

  it('shows the live queue and plays a row on tap', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet('queue')

    const rows = within(screen.getByTestId('queue-list')).getAllByRole('button')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveAttribute('aria-current', 'true')

    act(() => player().playQueue([TRACKS[0], TRACKS[1], TRACKS[2]], 0, false))
    expect(within(screen.getByTestId('queue-list')).getAllByRole('button')).toHaveLength(3)

    fireEvent.click(within(screen.getByTestId('queue-list')).getAllByRole('button')[1])
    expect(player().currentTrack()?.asset_id).toBe('trk_2')
  })

  it('offers 0.75x–2x playback speed', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet()
    const tools = screen.getByTestId('playback-settings')
    expect(screen.getByTestId('speed-1')).not.toBeVisible()
    fireEvent.click(tools)
    expect(screen.getByTestId('speed-1')).toBeVisible()
    for (const value of [0.75, 1, 1.25, 1.5, 2]) {
      fireEvent.click(screen.getByTestId(`speed-${value}`))
      expect(player().playbackRate).toBe(value)
      expect(screen.getByTestId(`speed-${value}`)).toHaveAttribute('aria-pressed', 'true')
    }
    fireEvent.click(screen.getByTestId('eq-preset-vocal'))
    fireEvent.click(tools)
    expect(tools).toHaveTextContent('2×')
    expect(tools).toHaveTextContent('Voice')
    expect(screen.getByTestId('audio-eq-selector')).not.toBeVisible()
  })

  it('builds an A-B loop: Set A → Set B → Clear, with a visible loop band', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet()
    const bar = screen.getByTestId('ab-loop-bar')
    const tools = screen.getByTestId('playback-settings')
    fireEvent.click(tools)
    expect(bar).toHaveAttribute('data-loop-state', 'idle')
    expect(screen.queryByTestId('ab-clear')).toBeNull()

    act(() => player().setTime(10))
    fireEvent.click(screen.getByTestId('ab-set-a'))
    expect(player().loopA).toBe(10)
    expect(bar).toHaveAttribute('data-loop-state', 'armed')
    expect(bar).toHaveTextContent('From 0:10')

    act(() => player().setTime(25))
    fireEvent.click(screen.getByTestId('ab-set-b'))
    expect(player().loopB).toBe(25)
    expect(bar).toHaveAttribute('data-loop-state', 'active')
    expect(bar).toHaveTextContent('0:10 to 0:25, over and over')
    fireEvent.click(tools)
    expect(tools).toHaveTextContent('0:10–0:25')
    fireEvent.click(tools)
    expect(screen.getByTestId('scrubber-loop-band')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('ab-clear'))
    expect(player().loopA).toBeNull()
    expect(player().loopB).toBeNull()
    expect(screen.queryByTestId('scrubber-loop-band')).toBeNull()
  })

  it('Escape collapses the sheet — but only the editor when the editor is open', async () => {
    mockAudioApi()
    renderMusic(<NowPlayingSheet />)
    openSheet()

    fireEvent.click(screen.getByTestId('edit-lyrics-btn'))
    await screen.findByTestId('lyrics-editor')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('lyrics-editor')).toBeNull()
    expect(player().sheetOpen).toBe(true)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(player().sheetOpen).toBe(false)
  })
})

describe('Lyrics / notes editor', () => {
  const openEditor = async () => {
    act(() => {
      player().playQueue([TRACKS[0]], 0, false)
      player().openSheet('player')
    })
    fireEvent.click(screen.getByTestId('edit-lyrics-btn'))
    return (await screen.findByTestId('lyrics-textarea')) as HTMLTextAreaElement
  }

  it('saves through updateAudioTrack, refreshes the queue, and registers one undoable entry', async () => {
    const calls = mockAudioApi()
    renderMusic(<NowPlayingSheet />)
    const area = await openEditor()
    expect(area.value).toBe(LRC)
    expect(screen.getByTestId('lyrics-editor')).toHaveTextContent('Notes are stored on this device only.')

    fireEvent.change(area, { target: { value: '[00:01.00]Edited' } })
    fireEvent.change(screen.getByTestId('notes-textarea'), { target: { value: 'check the bridge' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByTestId('lyrics-editor')).toBeNull())
    const patch = calls.find((call) => call.method === 'PATCH')
    expect(patch?.url).toBe('/api/v1/audio/tracks/trk_1')
    expect(patch?.body).toEqual({ lyrics_lrc: '[00:01.00]Edited' })
    expect(player().queue[0].lyrics_lrc).toBe('[00:01.00]Edited')
    expect(localStorage.getItem('weft-audio-note:trk_1')).toBe('check the bridge')
    expect(toastTitles()).toContain('Saved “Glass Harbor”')

    const { past } = useUndoStore.getState()
    expect(past).toHaveLength(1)
    expect(past[0]).toMatchObject({
      scope: 'audio',
      coalesceKey: 'lyrics:trk_1',
      label: 'Edit lyrics · Glass Harbor',
    })

    await act(async () => {
      await useUndoStore.getState().undo()
    })
    const patches = calls.filter((call) => call.method === 'PATCH')
    expect(patches[1].body).toEqual({ lyrics_lrc: LRC })
    expect(player().queue[0].lyrics_lrc).toBe(LRC)
    expect(localStorage.getItem('weft-audio-note:trk_1')).toBeNull()

    await act(async () => {
      await useUndoStore.getState().redo()
    })
    expect(player().queue[0].lyrics_lrc).toBe('[00:01.00]Edited')
    expect(localStorage.getItem('weft-audio-note:trk_1')).toBe('check the bridge')
  })

  it('keeps a note editable and does not send lyrics or report success if local storage refuses it', async () => {
    const calls = mockAudioApi()
    renderMusic(<NowPlayingSheet />)
    const area = await openEditor()
    fireEvent.change(area, { target: { value: 'corrected words' } })
    fireEvent.change(screen.getByTestId('notes-textarea'), { target: { value: 'a note to keep' } })
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota') })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not save')
      expect(screen.getByTestId('notes-textarea')).toHaveValue('a note to keep')
      expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(0)
      expect(useUndoStore.getState().past).toHaveLength(0)
    } finally {
      write.mockRestore()
    }
  })

  it('does nothing (and keeps Save disabled) until something changed', async () => {
    const calls = mockAudioApi()
    renderMusic(<NowPlayingSheet />)
    await openEditor()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(0)
    expect(useUndoStore.getState().past).toHaveLength(0)
  })

  it('keeps the editor open and reports a failed save without registering undo', async () => {
    mockAudioApi({
      override: (call) =>
        call.method === 'PATCH'
          ? new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'disk full' } }), {
              status: 500,
              headers: { 'Content-Type': 'application/json' },
            })
          : undefined,
    })
    renderMusic(<NowPlayingSheet />)
    const area = await openEditor()
    fireEvent.change(area, { target: { value: 'x' } })
    fireEvent.change(screen.getByTestId('notes-textarea'), { target: { value: 'also changed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    // It is said where the words still stand.
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save changes')
    expect(localStorage.getItem('weft-audio-note:trk_1')).toBeNull()
    expect(screen.getByTestId('lyrics-editor')).toBeInTheDocument()
    expect(useUndoStore.getState().past).toHaveLength(0)
    expect(player().queue[0].lyrics_lrc).toBe(LRC)
  })

  it('asks before what was typed is thrown away', async () => {
    const calls = mockAudioApi()
    renderMusic(<NowPlayingSheet />)
    act(() => {
      player().playQueue([TRACKS[0]], 0, false)
      player().openSheet('player')
    })
    const pen = screen.getByTestId('edit-lyrics-btn')
    pen.focus()
    fireEvent.click(pen)
    const area = (await screen.findByTestId('lyrics-textarea')) as HTMLTextAreaElement
    // It opens at the beginning of the song.
    expect(area.selectionStart).toBe(0)
    fireEvent.change(area, { target: { value: 'half a verse' } })
    area.setSelectionRange(4, 4)

    // Escape does not close over unsaved words, and answering no brings them back.
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(await screen.findByTestId('lyrics-discard')).toHaveTextContent('What you typed here will be lost.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    const back = (await screen.findByTestId('lyrics-textarea')) as HTMLTextAreaElement
    expect(back).toHaveValue('half a verse')
    expect(back.selectionStart).toBe(4)
    expect(player().sheetOpen).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(await screen.findByTestId('lyrics-discard-yes'))
    await waitFor(() => expect(screen.queryByTestId('lyrics-discard')).toBeNull())
    expect(screen.queryByTestId('lyrics-editor')).toBeNull()
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(0)
    expect(pen).toHaveFocus()
  })

  it('saves with the command key and Enter, and writes no time while another song plays', async () => {
    const calls = mockAudioApi()
    renderMusic(<NowPlayingSheet />)
    const area = await openEditor()
    act(() => player().playQueue([TRACKS[1]], 0, false))
    expect(screen.getByTestId('insert-timestamp')).toBeDisabled()
    expect(screen.getByTestId('lyrics-editor')).toHaveTextContent('Another song is playing')

    fireEvent.change(area, { target: { value: 'by the keys' } })
    fireEvent.keyDown(area, { key: 'Enter', metaKey: true })
    await waitFor(() => expect(screen.queryByTestId('lyrics-editor')).toBeNull())
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ lyrics_lrc: 'by the keys' })
  })

  it('inserts an LRC timestamp for the current position at the start of the caret line', async () => {
    mockAudioApi()
    renderMusic(<NowPlayingSheet />)
    const area = await openEditor()
    expect(area.parentElement).toHaveClass('max-md:gap-2')
    fireEvent.change(area, { target: { value: 'line one\nline two' } })
    act(() => player().setTime(72.5))
    area.setSelectionRange(12, 12)
    fireEvent.click(screen.getByTestId('insert-timestamp'))

    expect(area.value).toBe('line one\n[01:12.50]line two')
  })
})

describe('GlobalAudioEngine', () => {
  let media: ReturnType<typeof installMediaStub>
  let calls: ApiCall[]
  const audio = () => screen.getByTestId('global-audio-engine') as HTMLAudioElement
  const reports = () => calls.filter((call) => call.url.endsWith(':play'))

  beforeEach(() => {
    media = installMediaStub()
    calls = mockAudioApi()
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'mediaSession')
  })

  it('is inert with nothing queued (no load, no play, no src)', () => {
    renderMusic(<GlobalAudioEngine />)
    expect(media.load).not.toHaveBeenCalled()
    expect(media.play).not.toHaveBeenCalled()
    expect(audio().hasAttribute('src')).toBe(false)
  })

  it('loads a source once and never reloads it on play / pause toggles', () => {
    renderMusic(<GlobalAudioEngine />)
    act(() => player().playQueue([TRACKS[0], TRACKS[1]], 0, false))

    expect(audio().getAttribute('src')).toBe('/media/trk_1.flac')
    expect(media.load).toHaveBeenCalledTimes(1)
    expect(media.play).toHaveBeenCalled()
    expect(player().pendingSeekSec).toBeNull()

    act(() => player().togglePlay())
    expect(media.pause).toHaveBeenCalled()
    act(() => player().togglePlay())
    act(() => player().togglePlay())
    act(() => player().togglePlay())
    expect(media.load).toHaveBeenCalledTimes(1)

    act(() => player().next())
    expect(audio().getAttribute('src')).toBe('/media/trk_2.flac')
    expect(media.load).toHaveBeenCalledTimes(2)
  })

  it('applies speed (including as the default, which load() would otherwise reset), volume and mute', () => {
    renderMusic(<GlobalAudioEngine />)
    act(() => player().playQueue([TRACKS[0]], 0, false))

    act(() => player().setPlaybackRate(1.5))
    expect(audio().playbackRate).toBe(1.5)
    expect(audio().defaultPlaybackRate).toBe(1.5)
    act(() => player().setVolume(0.4))
    expect(audio().volume).toBe(0.4)
    act(() => player().toggleMuted())
    expect(audio().muted).toBe(true)
  })

  it('seeks and mirrors the element clock into the store', () => {
    renderMusic(<GlobalAudioEngine />)
    act(() => player().playQueue([TRACKS[0]], 0, false))

    act(() => player().seekTo(42))
    expect(audio().currentTime).toBe(42)
    expect(player().pendingSeekSec).toBeNull()

    Object.defineProperty(audio(), 'duration', { configurable: true, value: 200 })
    audio().currentTime = 12.5
    fireEvent.timeUpdate(audio())
    expect(player().currentTimeSec).toBe(12.5)
    expect(player().durationSec).toBe(200)
  })

  it('enforces the A-B loop on timeupdate and between frames', async () => {
    renderMusic(<GlobalAudioEngine />)
    act(() => {
      player().playQueue([TRACKS[0]], 0, false)
      player().setTime(10)
      player().setLoopPoint()
      player().setTime(25)
      player().setLoopPoint()
    })
    expect([player().loopA, player().loopB]).toEqual([10, 25])

    audio().currentTime = 25.2
    fireEvent.timeUpdate(audio())
    expect(audio().currentTime).toBe(10)

    audio().currentTime = 26
    await waitFor(() => expect(audio().currentTime).toBe(10))
  })

  it('advances on ended, and restarts the same track for repeat-one and single-track loops', () => {
    renderMusic(<GlobalAudioEngine />)
    act(() => player().playQueue([TRACKS[0], TRACKS[1]], 0, false))
    fireEvent.ended(audio())
    expect(player().currentTrack()?.asset_id).toBe('trk_2')

    // A finished element is paused even though the store still says "playing".
    act(() => useAudioPlayerStore.setState({ repeat: 'one' }))
    audio().pause()
    audio().currentTime = 199
    const playsBefore = media.play.mock.calls.length
    act(() => fireEvent.ended(audio()))
    expect(player().currentTrack()?.asset_id).toBe('trk_2')
    expect(audio().currentTime).toBe(0)
    expect(media.play.mock.calls.length).toBeGreaterThan(playsBefore)

    act(() => {
      useAudioPlayerStore.setState({ repeat: 'all' })
      player().playQueue([TRACKS[3]], 0, false)
    })
    audio().pause()
    const playsLoop = media.play.mock.calls.length
    act(() => fireEvent.ended(audio()))
    expect(player().playing).toBe(true)
    expect(media.play.mock.calls.length).toBeGreaterThan(playsLoop)
  })

  it('stops (does not loop forever) at the end of the queue when repeat is off', () => {
    renderMusic(<GlobalAudioEngine />)
    act(() => {
      useAudioPlayerStore.setState({ repeat: 'off' })
      player().playQueue([TRACKS[0]], 0, false)
    })
    act(() => fireEvent.ended(audio()))
    expect(player().playing).toBe(false)
  })

  it('treats a blocked autoplay as paused, but ignores AbortError from a superseded load', async () => {
    renderMusic(<GlobalAudioEngine />)
    media.play.mockImplementationOnce(() =>
      Promise.reject(new DOMException('interrupted by a new load', 'AbortError')),
    )
    act(() => player().playQueue([TRACKS[0]], 0, false))
    await act(async () => undefined)
    expect(player().playing).toBe(true)

    media.play.mockImplementationOnce(() =>
      Promise.reject(new DOMException('autoplay blocked', 'NotAllowedError')),
    )
    act(() => player().playQueue([TRACKS[1]], 0, false))
    await waitFor(() => expect(player().playing).toBe(false))
  })

  it('toasts and pauses when the file cannot be played', () => {
    renderMusic(<GlobalAudioEngine />)
    act(() => player().playQueue([TRACKS[0]], 0, false))
    act(() => fireEvent.error(audio()))
    expect(player().playing).toBe(false)
    expect(toastTitles()).toContain('Could not play “Glass Harbor”')
  })

  it('reports plays with a throttled :play progress ping and flushes on pause', () => {
    renderMusic(<GlobalAudioEngine />)
    act(() => player().playQueue([TRACKS[0]], 0, false))

    fireEvent.playing(audio())
    fireEvent.playing(audio())
    expect(reports()).toHaveLength(1)
    expect(reports()[0]).toMatchObject({
      method: 'POST',
      url: '/api/v1/audio/tracks/trk_1:play',
      body: { position_ms: 0, increment_play: true },
    })

    audio().currentTime = 10
    fireEvent.timeUpdate(audio())
    expect(reports()).toHaveLength(1)

    audio().currentTime = 16
    fireEvent.timeUpdate(audio())
    expect(reports()).toHaveLength(2)
    expect(reports()[1].body).toEqual({ position_ms: 16_000, increment_play: false })

    audio().currentTime = 20
    fireEvent.timeUpdate(audio())
    expect(reports()).toHaveLength(2)
    fireEvent.pause(audio())
    expect(reports()).toHaveLength(3)
    expect(reports()[2].body).toEqual({ position_ms: 20_000, increment_play: false })
  })

  it('keeps playing when the stats endpoint is down', async () => {
    vi.restoreAllMocks()
    media = installMediaStub()
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'))
    renderMusic(<GlobalAudioEngine />)
    act(() => player().playQueue([TRACKS[0]], 0, false))
    fireEvent.playing(audio())
    await act(async () => undefined)
    expect(player().playing).toBe(true)
  })

  it('publishes lock-screen metadata and wires media-session actions to the player', () => {
    class FakeMediaMetadata {
      constructor(public init: Record<string, unknown>) {}
    }
    vi.stubGlobal('MediaMetadata', FakeMediaMetadata)
    const handlers = new Map<string, (details?: unknown) => void>()
    const session = {
      metadata: null as FakeMediaMetadata | null,
      playbackState: 'none',
      setActionHandler: vi.fn((action: string, handler: ((details?: unknown) => void) | null) => {
        if (handler) handlers.set(action, handler)
        else handlers.delete(action)
      }),
      setPositionState: vi.fn(),
    }
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session })

    const { unmount } = renderMusic(<GlobalAudioEngine />)
    act(() => player().playQueue([TRACKS[0], TRACKS[1]], 0, false))

    expect(session.metadata?.init).toMatchObject({
      title: 'Glass Harbor',
      artist: 'Aurora Vale',
      album: 'Night Signals',
    })
    expect(session.playbackState).toBe('playing')
    for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']) {
      expect(handlers.has(action), action).toBe(true)
    }

    act(() => handlers.get('nexttrack')?.())
    expect(player().currentTrack()?.asset_id).toBe('trk_2')
    act(() => handlers.get('seekto')?.({ seekTime: 33 }))
    expect(player().currentTimeSec).toBe(33)
    act(() => handlers.get('pause')?.())
    expect(player().playing).toBe(false)
    expect(session.playbackState).toBe('paused')
    expect(session.setPositionState).toHaveBeenCalled()

    unmount()
    expect(handlers.size).toBe(0)
  })
})

describe('WavyAudioScrubber', () => {
  const setup = (props: Partial<ComponentProps<typeof WavyAudioScrubber>> = {}) => {
    const onSeek = vi.fn()
    renderMusic(<WavyAudioScrubber current={50} duration={200} onSeek={onSeek} {...props} />)
    const slider = screen.getByRole('slider')
    slider.getBoundingClientRect = () =>
      ({ left: 100, top: 0, width: 200, height: 32, right: 300, bottom: 32, x: 100, y: 0 }) as DOMRect
    return { onSeek, slider }
  }

  it('exposes slider semantics with human-readable time', () => {
    const { slider } = setup()
    expect(slider).toHaveAttribute('aria-valuemin', '0')
    expect(slider).toHaveAttribute('aria-valuemax', '200')
    expect(slider).toHaveAttribute('aria-valuenow', '50')
    expect(slider).toHaveAttribute('aria-valuetext', '0:50 / 3:20')
    expect(slider.className).toContain('touch-none')
  })

  it('draws a valid, tileable sine path, a thin rail and a vertical pill thumb', () => {
    setup()
    const d = screen.getByTestId('scrubber-wave').getAttribute('d') as string
    expect(d.startsWith('M-22.0 ')).toBe(true)
    const points = [...d.matchAll(/[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])])
    expect(points.length).toBeGreaterThan(100)
    const ys = points.map(([, y]) => y)
    expect(Math.min(...ys)).toBeCloseTo(12, 0)
    expect(Math.max(...ys)).toBeCloseTo(20, 0)
    // One wavelength (22px) later the curve repeats exactly, so the CSS drift loops seamlessly.
    const at = (x: number) => points.find(([px]) => px === x)?.[1] as number
    expect(at(0)).toBeCloseTo(at(22), 1)
    expect(buildWavePath(100, 0).split('L').length).toBeGreaterThan(50)

    const thumb = screen.getByTestId('scrubber-thumb')
    expect(thumb.style.left).toBe('25%')
    expect(thumb.className).toContain('rounded-full')
    expect(thumb.className).toContain('w-1.5')
  })

  it('only drifts while playing; paused it relaxes into a calm line', () => {
    setup()
    expect(screen.getByTestId('scrubber-wave').getAttribute('class')).not.toContain('music-wave-drift')
    cleanup()
    setup({ playing: true })
    expect(screen.getByTestId('scrubber-wave').getAttribute('class')).toContain('music-wave-drift')
  })

  it('seeks on press and while dragging, clamps to the rail, and stops after release', () => {
    const { onSeek, slider } = setup()
    fireEvent.pointerDown(slider, { clientX: 150, pointerId: 1, button: 0 })
    expect(onSeek).toHaveBeenLastCalledWith(50)
    expect(slider).toHaveAttribute('data-dragging', 'true')

    fireEvent.pointerMove(slider, { clientX: 250, pointerId: 1 })
    expect(onSeek).toHaveBeenLastCalledWith(150)
    fireEvent.pointerMove(slider, { clientX: 20, pointerId: 1 })
    expect(onSeek).toHaveBeenLastCalledWith(0)
    fireEvent.pointerMove(slider, { clientX: 999, pointerId: 1 })
    expect(onSeek).toHaveBeenLastCalledWith(200)

    fireEvent.pointerUp(slider, { pointerId: 1 })
    expect(slider).toHaveAttribute('data-dragging', 'false')
    const calls = onSeek.mock.calls.length
    fireEvent.pointerMove(slider, { clientX: 200, pointerId: 1 })
    expect(onSeek.mock.calls.length).toBe(calls)
  })

  it('ignores secondary mouse buttons and zero-length media', () => {
    const { onSeek, slider } = setup()
    fireEvent.pointerDown(slider, { clientX: 150, pointerId: 1, button: 2, pointerType: 'mouse' })
    expect(onSeek).not.toHaveBeenCalled()
    cleanup()
    const idle = setup({ duration: 0, current: 0 })
    fireEvent.pointerDown(idle.slider, { clientX: 150, pointerId: 1, button: 0 })
    expect(idle.onSeek).not.toHaveBeenCalled()
  })

  it('is keyboard operable (arrows, Shift = ±15s, Home / End, clamped)', () => {
    const { onSeek, slider } = setup()
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(onSeek).toHaveBeenLastCalledWith(55)
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(onSeek).toHaveBeenLastCalledWith(45)
    fireEvent.keyDown(slider, { key: 'ArrowRight', shiftKey: true })
    expect(onSeek).toHaveBeenLastCalledWith(65)
    fireEvent.keyDown(slider, { key: 'Home' })
    expect(onSeek).toHaveBeenLastCalledWith(0)
    fireEvent.keyDown(slider, { key: 'End' })
    expect(onSeek).toHaveBeenLastCalledWith(200)
    const before = onSeek.mock.calls.length
    fireEvent.keyDown(slider, { key: 'a' })
    expect(onSeek.mock.calls.length).toBe(before)
  })

  it('renders the A-B band between its two markers', () => {
    setup({ loop: { a: 50, b: 150 } })
    const band = screen.getByTestId('scrubber-loop-band')
    expect(band.style.left).toBe('25%')
    expect(band.style.width).toBe('50%')
  })
})

describe('SyncedLyricsView', () => {
  const renderLyrics = (currentTime: number, onSeek = vi.fn(), raw = LRC) =>
    ({ onSeek, ...render(<SyncedLyricsView raw={raw} currentTime={currentTime} onSeek={onSeek} />) })
  const line = (text: string) => screen.getByRole('button', { name: new RegExp(text) })

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })

  it('keeps the active line crisp, dims its neighbours and softly blurs distant lines', () => {
    renderLyrics(12)
    expect(line('Second line')).toHaveAttribute('data-lyric-state', 'active')
    expect(line('Second line').className).toContain('font-bold')
    expect(line('Second line').className).not.toContain('blur')

    for (const near of ['First line', 'Third line']) {
      expect(line(near)).toHaveAttribute('data-lyric-state', 'near')
      expect(line(near).className).not.toContain('blur')
      expect(line(near).className).toContain('text-[var(--ink-2)]')
    }
    for (const far of ['Fourth line', 'Fifth line']) {
      expect(line(far)).toHaveAttribute('data-lyric-state', 'far')
      expect(line(far).className).toContain('blur-[1.2px]')
      expect(line(far).className).toContain('text-[var(--ink-2)]')
      expect(line(far).className).not.toContain('opacity-40')
      expect(line(far).firstElementChild).toHaveClass('text-[var(--ink-2)]')
    }
  })

  it('does not revive a previous search when returning to the original track', () => {
    const view = (n: number) => <SyncedLyricsView raw={LRC} currentTime={12} track={TRACKS[n]} onSeek={vi.fn()} />
    const { rerender } = render(view(0))
    fireEvent.click(screen.getByTestId('lyrics-search-btn'))
    fireEvent.change(screen.getByTestId('lyrics-filter-input'), { target: { value: 'first' } })
    rerender(view(1))
    expect(screen.queryByTestId('lyrics-filter-input')).toBeNull()
    rerender(view(0))
    expect(screen.queryByTestId('lyrics-filter-input')).toBeNull()
  })

  it('seeks to a line when it is tapped', () => {
    const { onSeek } = renderLyrics(12)
    fireEvent.click(line('Fifth line'))
    expect(onSeek).toHaveBeenCalledWith(25)
  })

  it('follows the active line, but backs off while the user scrolls by hand', () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const { rerender, container } = renderLyrics(0)
    expect(scrollIntoView).not.toHaveBeenCalled()

    rerender(<SyncedLyricsView raw={LRC} currentTime={12} onSeek={vi.fn()} />)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })

    fireEvent.wheel(container.firstElementChild as Element)
    rerender(<SyncedLyricsView raw={LRC} currentTime={17} onSeek={vi.fn()} />)
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('shows bilingual sub-lines, plain lyrics without seeking, and an empty state', () => {
    const { unmount } = renderLyrics(6, vi.fn(), '[00:05.00]Hello / 你好\n[00:09.00]World')
    expect(screen.getByText('你好')).toBeInTheDocument()
    unmount()

    const plain = renderLyrics(0, vi.fn(), 'just words\nno stamps')
    expect(screen.getByTestId('plain-lyrics')).toHaveTextContent('just words')
    expect(screen.queryByRole('button')).toBeNull()
    plain.unmount()

    renderLyrics(0, vi.fn(), '   ')
    expect(screen.getByTestId('synced-lyrics-empty')).toHaveTextContent('No synced lyrics')
  })
})

describe('Playlists · create, edit, reorder, delete — all undoable', () => {
  const writes = (calls: ApiCall[]) => calls.filter((call) => call.method !== 'GET')
  const undo = () => act(async () => void (await useUndoStore.getState().undo()))
  const redo = () => act(async () => void (await useUndoStore.getState().redo()))

  it('creates a playlist from picked, reordered tracks, and undo / redo delete / recreate it', async () => {
    const calls = mockAudioApi()
    renderMusic(<MusicPage />)
    fireEvent.click(await screen.findByTestId('music-new-playlist'))
    await screen.findByTestId('playlist-form')

    const save = screen.getByTestId('playlist-save-btn')
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByTestId('playlist-name'), { target: { value: '  Focus  ' } })
    expect(save).toBeEnabled()

    fireEvent.click(screen.getByTestId('playlist-add-trk_2'))
    fireEvent.click(screen.getByTestId('playlist-add-trk_1'))
    expect(screen.queryByTestId('playlist-add-trk_1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Move up: Glass Harbor' }))
    fireEvent.click(save)

    await waitFor(() => expect(screen.queryByTestId('playlist-form')).toBeNull())
    expect(writes(calls)).toEqual([
      expect.objectContaining({
        method: 'POST',
        url: '/api/v1/audio/playlists',
        body: { name: 'Focus', track_ids: ['trk_1', 'trk_2'] },
      }),
    ])
    expect(toastTitles()).toContain('Saved playlist “Focus”')
    expect(useUndoStore.getState().past[0]).toMatchObject({
      scope: 'audio',
      label: 'Create playlist · Focus',
    })

    await undo()
    expect(writes(calls)[1]).toMatchObject({ method: 'DELETE', url: '/api/v1/audio/playlists/pl_new' })
    await redo()
    expect(writes(calls)[2]).toMatchObject({
      method: 'POST',
      body: { name: 'Focus', track_ids: ['trk_1', 'trk_2'] },
    })
  })

  it('renaming only sends a PATCH (no track rewrite) and undo restores the old name', async () => {
    const calls = mockAudioApi()
    renderMusic(<MusicPage />, { route: '/music?tab=playlists&item=pl_1' })
    await screen.findByTestId('music-detail')
    fireEvent.click(screen.getByTestId('page-title-menu'))
    fireEvent.click(await screen.findByTestId('context-menu-item-edit-playlist'))
    await screen.findByTestId('playlist-form')

    expect(screen.getByTestId('playlist-save-btn')).toBeDisabled()
    expect((screen.getByTestId('playlist-name') as HTMLInputElement).value).toBe('Late Night')
    fireEvent.change(screen.getByTestId('playlist-name'), { target: { value: 'Late Night II' } })
    fireEvent.click(screen.getByTestId('playlist-save-btn'))

    await waitFor(() => expect(screen.queryByTestId('playlist-form')).toBeNull())
    expect(writes(calls)).toEqual([
      expect.objectContaining({
        method: 'PATCH',
        url: '/api/v1/audio/playlists/pl_1',
        body: { name: 'Late Night II' },
      }),
    ])
    await undo()
    expect(writes(calls)[1]).toMatchObject({ method: 'PATCH', body: { name: 'Late Night' } })
  })

  it('reordering only sends the new item order, via buttons or drag-and-drop', async () => {
    const calls = mockAudioApi()
    renderMusic(<MusicPage />, { route: '/music?tab=playlists&item=pl_1' })
    await screen.findByTestId('music-detail')
    fireEvent.click(screen.getByTestId('page-title-menu'))
    fireEvent.click(await screen.findByTestId('context-menu-item-edit-playlist'))
    await screen.findByTestId('playlist-form')

    const order = () =>
      within(screen.getByTestId('playlist-items'))
        .getAllByRole('listitem')
        .map((item) => item.dataset.testid)
    expect(order()).toEqual(['playlist-item-trk_3', 'playlist-item-trk_1'])
    expect(screen.getByRole('button', { name: 'Move up: Paper Lanterns' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move down: Glass Harbor' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Move down: Paper Lanterns' }))
    expect(order()).toEqual(['playlist-item-trk_1', 'playlist-item-trk_3'])

    fireEvent.dragStart(screen.getByTestId('playlist-item-trk_1'))
    fireEvent.dragOver(screen.getByTestId('playlist-item-trk_3'))
    fireEvent.drop(screen.getByTestId('playlist-item-trk_3'))
    expect(order()).toEqual(['playlist-item-trk_3', 'playlist-item-trk_1'])
    expect(screen.getByTestId('playlist-save-btn')).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove: Paper Lanterns' }))
    fireEvent.click(screen.getByTestId('playlist-save-btn'))
    await waitFor(() => expect(screen.queryByTestId('playlist-form')).toBeNull())
    expect(writes(calls)).toEqual([
      expect.objectContaining({
        method: 'PUT',
        url: '/api/v1/audio/playlists/pl_1/items',
        body: { track_ids: ['trk_1'] },
      }),
    ])
    await undo()
    expect(writes(calls)[1]).toMatchObject({ method: 'PUT', body: { track_ids: ['trk_3', 'trk_1'] } })
  })

  it('searches the library when adding songs', async () => {
    mockAudioApi()
    renderMusic(<MusicPage />)
    fireEvent.click(await screen.findByTestId('music-new-playlist'))
    await screen.findByTestId('playlist-form')

    fireEvent.change(screen.getByTestId('playlist-search'), { target: { value: 'copper' } })
    expect(screen.getByTestId('playlist-add-trk_4')).toBeInTheDocument()
    expect(screen.queryByTestId('playlist-add-trk_1')).toBeNull()
    fireEvent.change(screen.getByTestId('playlist-search'), { target: { value: 'zzz' } })
    expect(screen.getByText('No matching songs')).toBeInTheDocument()
  })

  it('deletes after confirmation, returns to the list, and undo recreates it with its tracks', async () => {
    const calls = mockAudioApi()
    renderMusic(<MusicPage />, { route: '/music?tab=playlists&item=pl_1' })
    await screen.findByTestId('music-detail')
    fireEvent.click(screen.getByTestId('page-title-menu'))
    fireEvent.click(await screen.findByTestId('context-menu-item-delete-playlist'))
    expect(writes(calls)).toHaveLength(0)

    fireEvent.click(await screen.findByTestId('delete-playlist-yes'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/music\?tab=playlists$/))
    expect(writes(calls)[0]).toMatchObject({ method: 'DELETE', url: '/api/v1/audio/playlists/pl_1' })
    expect(toastTitles()).toContain('Deleted playlist “Late Night”')

    await undo()
    expect(writes(calls)[1]).toMatchObject({
      method: 'POST',
      url: '/api/v1/audio/playlists',
      body: { name: 'Late Night', description: 'After-hours rotation', track_ids: ['trk_3', 'trk_1'] },
    })
  })

  it('"Add to playlist" appends to an existing playlist, and refuses duplicates', async () => {
    const calls = mockAudioApi()
    renderMusic(<MusicPage />)
    await onTrack('Low Tide Radio', 'Add to playlist')
    const picker = await screen.findByTestId('playlist-picker')
    expect(within(picker).getByTestId('picker-new-playlist')).toHaveTextContent('New playlist…')

    fireEvent.click(within(picker).getByTestId('picker-playlist-pl_1'))
    await waitFor(() => expect(screen.queryByTestId('playlist-picker')).toBeNull())
    expect(writes(calls)).toEqual([
      expect.objectContaining({
        method: 'PUT',
        url: '/api/v1/audio/playlists/pl_1/items',
        body: { track_ids: ['trk_3', 'trk_1', 'trk_2'] },
      }),
    ])
    expect(toastTitles()).toContain('Added to “Late Night”')

    await onTrack('Glass Harbor', 'Add to playlist')
    fireEvent.click(within(await screen.findByTestId('playlist-picker')).getByTestId('picker-playlist-pl_1'))
    await waitFor(() => expect(toastTitles()).toContain('Already in “Late Night”'))
    expect(writes(calls)).toHaveLength(1)
  })

  it('"New playlist…" from a track opens the editor with that track pre-selected', async () => {
    mockAudioApi()
    renderMusic(<MusicPage />)
    await onTrack('Low Tide Radio', 'Add to playlist')
    fireEvent.click(await screen.findByTestId('picker-new-playlist'))

    await screen.findByTestId('playlist-form')
    expect(screen.getByTestId('playlist-item-trk_2')).toBeInTheDocument()
    expect((screen.getByTestId('playlist-name') as HTMLInputElement).value).toBe('')
  })

  it('uses a bottom sheet for the picker on phones, reached from the row action sheet', async () => {
    installMatchMedia(true)
    mockAudioApi()
    renderMusic(<MusicPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Track actions: Low Tide Radio' }))
    fireEvent.click(await screen.findByTestId('track-action-playlist'))

    const sheet = await screen.findByTestId('add-to-playlist-sheet')
    expect(sheet).toHaveAttribute('aria-modal', 'true')
    expect(within(sheet).getByTestId('picker-playlist-pl_1')).toBeInTheDocument()
  })

})

describe('MobileBottomNav', () => {
  it('marks the active destination and opens unified Quick Capture from +', () => {
    useUIStore.setState({ captureModalOpen: false, captureModalTab: 'url' })
    renderMusic(<MobileBottomNav />, { route: '/music' })
    const nav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(nav.className).toContain('md:hidden')
    expect(nav.className).toContain('safe-area-inset-bottom')

    expect(within(nav).getByRole('link', { name: 'Library' })).not.toHaveAttribute('aria-current')
    expect(within(nav).getByRole('link', { name: 'Build' })).not.toHaveAttribute('aria-current')
    expect(within(nav).getByRole('link', { name: 'Tasks' })).not.toHaveAttribute('aria-current')
    expect(within(nav).getByRole('link', { name: 'Me' })).toHaveAttribute('href', '/settings')

    fireEvent.click(within(nav).getByTestId('mobile-create'))
    expect(useUIStore.getState().captureModalOpen).toBe(true)
    expect(useUIStore.getState().captureModalTab).toBe('local')
  })

  it.each([
    ['/', 'Library'],
    ['/library?q=type%3Aaudio', 'Library'],
    ['/build/example', 'Build'],
    ['/tasks', 'Tasks'],
    ['/settings', 'Me'],
  ])('highlights the right tab for %s', (route, label) => {
    renderMusic(<MobileBottomNav />, { route })
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
  })

  it('disables Create while the daemon is read-only', () => {
    useUIStore.setState({ daemonReadonly: true })
    renderMusic(<MobileBottomNav />)
    expect(screen.getByTestId('mobile-create')).toBeDisabled()
  })
})

describe('Mobile PWA shell (< 768px) and desktop parity', () => {
  const renderShell = (route = '/music') => renderMusic(<StudioRoutes />, { route })

  beforeEach(() => {
    installMediaStub()
  })

  it('phone: full-bleed shell, tab bar, compact top bar, no pinned rail or edge handles', async () => {
    installMatchMedia(true)
    mockAudioApi()
    renderShell()
    await screen.findByTestId('track-row-trk_1')

    const shell = screen.getByTestId('weft-shell')
    expect(shell.className).toContain('h-dvh')
    expect(shell.className).toContain('pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))]')
    expect(shell.className).toContain('pt-[env(safe-area-inset-top)]')
    expect(shell.className).not.toContain('p-2.5')
    for (const id of ['left-rail', 'left-edge-handle', 'right-edge-handle', 'right-inspector']) {
      expect(screen.queryByTestId(id), id).toBeNull()
    }
    expect(screen.getByTestId('mobile-bottom-nav')).toBeInTheDocument()

    const bar = screen.getByTestId('top-query-bar')
    expect(within(bar).getByTestId('mobile-menu-btn')).toBeInTheDocument()
    expect(within(bar).queryByTestId('theme-switcher-btn')).toBeNull()
    // Capturing is in the bar at the bottom, so the top bar has no button of its own for it.
    expect(within(bar).queryByRole('button', { name: 'Capture' })).toBeNull()
    fireEvent.click(within(screen.getByTestId('mobile-bottom-nav')).getByRole('button', { name: 'Create' }))
    expect(useUIStore.getState().captureModalOpen).toBe(true)
  })

  it('phone: the hamburger opens the full navigation as a drawer that closes on Escape, scrim and navigation', async () => {
    installMatchMedia(true)
    mockAudioApi()
    renderShell()
    await screen.findByTestId('track-row-trk_1')

    fireEvent.click(screen.getByTestId('mobile-menu-btn'))
    const drawer = await screen.findByTestId('mobile-nav-drawer')
    expect(zIndexOf(drawer)).toBe(72)
    expect(within(drawer).getByTestId('left-rail')).toBeInTheDocument()
    expect(within(drawer).queryByTestId('left-drawer-pin-btn')).toBeNull()
    expect(within(drawer).queryByTestId('left-rail-collapse-btn')).toBeNull()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('mobile-nav-drawer')).toBeNull()

    fireEvent.click(screen.getByTestId('mobile-menu-btn'))
    fireEvent.click(within(await screen.findByTestId('mobile-nav-drawer')).getAllByRole('button', { name: 'Close' })[0])
    expect(screen.queryByTestId('mobile-nav-drawer')).toBeNull()

    fireEvent.click(screen.getByTestId('mobile-menu-btn'))
    fireEvent.click(within(await screen.findByTestId('mobile-nav-drawer')).getByRole('button', { name: 'Library' }))
    await waitFor(() => expect(screen.queryByTestId('mobile-nav-drawer')).toBeNull())
    expect(screen.getByTestId('location')).toHaveTextContent('/library')
  })

  it('phone: the drawer\'s More pages leads to /music', async () => {
    installMatchMedia(true)
    mockAudioApi()
    renderShell('/library')
    fireEvent.click(await screen.findByTestId('mobile-menu-btn'))
    fireEvent.click(within(await screen.findByTestId('mobile-nav-drawer')).getByRole('button', { name: 'More pages' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Music/ }))
    expect(await screen.findByTestId('track-row-trk_1')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/music')
  })

  it('follows the viewport live: crossing 768px swaps desktop chrome for the phone shell', async () => {
    const viewport = installMatchMedia(false)
    mockAudioApi()
    renderShell()
    await screen.findByTestId('track-row-trk_1')
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull()
    expect(screen.getByTestId('left-rail')).toBeInTheDocument()

    act(() => viewport.set(true))
    expect(screen.getByTestId('mobile-bottom-nav')).toBeInTheDocument()
    expect(screen.queryByTestId('left-rail')).toBeNull()

    act(() => viewport.set(false))
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull()
    expect(screen.getByTestId('left-rail')).toBeInTheDocument()
  })

  it('phone: hides desktop floating agent bar to avoid triple bottom stack, and AI thread opens as right-edge overlay dismissed by scrim', async () => {
    installMatchMedia(true)
    mockAudioApi()
    renderShell()
    await screen.findByTestId('track-row-trk_1')
    expect(screen.queryByTestId('floating-agent-bar')).toBeNull()
    expect(screen.queryByTestId('mobile-right-drawer')).toBeNull()

    act(() => useUIStore.setState({ inspectorTab: 'ai', rightDrawerMode: 'pinned', inspectorOpen: true }))
    const overlay = await screen.findByTestId('mobile-right-drawer')
    expect(within(overlay).getByTestId('right-inspector')).toBeInTheDocument()
    expect(screen.queryByTestId('floating-agent-bar')).toBeNull()

    fireEvent.click(overlay)
    expect(useUIStore.getState().rightDrawerMode).toBe('collapsed')
    await waitFor(() => expect(screen.queryByTestId('mobile-right-drawer')).toBeNull())
    expect(screen.queryByTestId('floating-agent-bar')).toBeNull()
  })

  it('mounts the engine and a mini-player that sits in the stage, lifted above the agent bar', async () => {
    mockAudioApi()
    renderShell()
    await screen.findByTestId('track-row-trk_1')
    expect(screen.getByTestId('global-audio-engine')).toBeInTheDocument()

    act(() => player().playQueue([TRACKS[0]], 0, false))
    const mini = screen.getByTestId('floating-mini-player')
    expect(screen.getByTestId('weft-center-stage').contains(mini)).toBe(true)
    expect(mini.className).toContain('md:bottom-[var(--composer-clear,5.5rem)]')
    // The Agent sheet lies over it. jsdom applies no stylesheet, so the sheet's layer is read from the token it uses.
    const sheet = (await screen.findByTestId('floating-agent-bar')).parentElement!
    const layer = /--z-agent-layer:\s*(\d+)/.exec(readFileSync('src/styles/paperTokens.css', 'utf8'))![1]
    expect(sheet).toHaveClass('agent-layer')
    expect(readFileSync('src/features/ai/layer/agentLayer.css', 'utf8')).toMatch(/\.agent-layer \{[^}]*z-index: var\(--z-agent-layer\)/)
    expect(zIndexOf(mini)).toBeLessThan(Number(layer))
  })

  it('keeps the mini-player alive across route changes (the engine is not tied to /music)', async () => {
    mockAudioApi()
    renderShell('/music')
    await screen.findByTestId('track-row-trk_1')
    act(() => player().playQueue([TRACKS[0]], 0, false))
    const engine = screen.getByTestId('global-audio-engine')

    fireEvent.click(within(screen.getByTestId('left-rail')).getByRole('button', { name: 'Library' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/library'))
    expect(screen.getByTestId('global-audio-engine')).toBe(engine)
    expect(screen.getByTestId('floating-mini-player')).toHaveTextContent('Glass Harbor')
  })

  it('desktop: uses edge-to-edge docked shell, plus a localised Music page and title', async () => {
    mockAudioApi()
    renderShell('/library')

    const rail = await screen.findByTestId('left-rail')
    expect(screen.getByTestId('weft-shell').className).toBe(
      'flex h-screen w-screen gap-0 overflow-hidden bg-[var(--bg-shell)] p-0 text-[var(--ink)]',
    )
    for (const id of ['mobile-bottom-nav', 'mobile-menu-btn', 'mobile-nav-drawer', 'mobile-right-drawer']) {
      expect(screen.queryByTestId(id), id).toBeNull()
    }

    fireEvent.click(within(rail).getByRole('button', { name: 'More pages' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Music/ }))
    await screen.findByTestId('track-row-trk_1')
    expect(screen.getByTestId('location')).toHaveTextContent('/music')
    expect(within(screen.getByTestId('top-query-bar')).getByText('Songs')).toBeInTheDocument()
    // Appearance and language moved from the top bar to the foot of the side bar.
    expect(within(screen.getByTestId('top-query-bar')).queryByTestId('theme-switcher-btn')).toBeNull()
    expect(within(screen.getByTestId('left-rail')).getByRole('link', { name: 'Settings' })).toBeInTheDocument()

    cleanup()
    setStudioLocale('zh-CN')
    renderShell('/library')
    fireEvent.click(within(await screen.findByTestId('left-rail')).getByRole('button', { name: '更多页面' }))
    expect(screen.getByRole('menuitem', { name: /^音乐/ })).toBeInTheDocument()
  })

  it('keeps <meta name="theme-color"> in step with the active theme on phones', async () => {
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.content = '#f8f8f6'
    document.head.appendChild(meta)
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, ...rest) =>
      element === document.documentElement
        ? ({ getPropertyValue: () => ' #131312 ' } as unknown as CSSStyleDeclaration)
        : real(element, ...rest),
    )
    installMatchMedia(true)
    mockAudioApi()
    renderShell()
    await screen.findByTestId('mobile-bottom-nav')

    expect(meta.content).toBe('#131312')
    meta.remove()
  })
})

describe('A sound on the wall of the library → global player', () => {
  const ASSET = {
    id: 'trk_1',
    blob_sha256: 'a'.repeat(64),
    title: 'Glass Harbor',
    stage: 'curated',
    rating: 4,
    source_type: 'local',
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    revision: 1,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    blob: {
      sha256: 'a'.repeat(64),
      size: 1024,
      mime: 'audio/flac',
      media_kind: 'audio',
      duration_ms: 200_000,
      created_at: '2026-12-01T00:00:00Z',
    },
  } as AssetDTO
  // Loud first half, quiet second half: survives the resampler's per-bucket max.
  const PEAKS = Array.from({ length: 96 }, (_, i) => (i < 48 ? 0.9 : 0.18))
  const withPeaks = { ...LIBRARY, tracks: [{ ...TRACKS[0], waveform_peaks: PEAKS }, ...TRACKS.slice(1)] }

  const tile = (asset = ASSET) => renderMusic(<AudioObject asset={asset} height={120} />)
  const bars = () => document.querySelectorAll('.obj-audio rect')
  const button = () => screen.getByRole('button')

  it('draws the real peaks once the audio library is known, and a shape of its own before', async () => {
    mockAudioApi({ library: withPeaks })
    tile()
    expect(bars()).toHaveLength(48)
    // The loud half fills the tile, the quiet half stands a fifth as high.
    await waitFor(() => expect(Number(bars()[47].getAttribute('height'))).toBeCloseTo(38 / 5))
    expect(Number(bars()[0].getAttribute('height'))).toBe(38)
  })

  it('has no <audio> of its own: Play hands the library track to the global player', async () => {
    mockAudioApi({ library: withPeaks })
    const { container } = tile()
    await waitFor(() => expect(Number(bars()[47].getAttribute('height'))).toBeCloseTo(38 / 5))
    expect(container.querySelector('audio')).toBeNull()
    expect(button()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button())
    expect(player().currentTrack()?.asset_id).toBe('trk_1')
    expect(player().currentTrack()?.audio_url).toBe('/media/trk_1.flac')
    expect(player().playing).toBe(true)
    expect(button()).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(button())
    expect(player().playing).toBe(false)
    expect(button()).toHaveAttribute('aria-pressed', 'false')
    expect(queueIds()).toEqual(['trk_1'])
  })

  it('still plays an asset the audio library does not know, straight from the vault', async () => {
    mockAudioApi({ library: { ...LIBRARY, tracks: [] } })
    tile({ ...ASSET, id: 'ast_loose', title: 'Loose take' } as AssetDTO)
    fireEvent.click(button())
    expect(player().currentTrack()).toMatchObject({
      asset_id: 'ast_loose',
      title: 'Loose take',
      audio_url: resolveAssetMediaUrl('ast_loose', 'original'),
      duration_ms: 200_000,
    })
    await act(async () => undefined)
  })

  it('fills its bars as far as the player is, and only for its own track', async () => {
    mockAudioApi({ library: withPeaks })
    tile()
    const heard = () => document.querySelectorAll('.obj-audio rect[data-heard]').length
    expect(heard()).toBe(0)
    act(() => { player().playQueue([TRACKS[0]], 0, false); player().setTime(100, 200) })
    expect(heard()).toBe(24)
    act(() => player().playQueue([TRACKS[3]], 0, false))
    expect(heard()).toBe(0)
    expect(button()).toHaveAttribute('aria-pressed', 'false')
    await act(async () => undefined)
  })
})

describe('useGlobalUndoRedo · behaviour preserved from AppShell', () => {
  function Harness({ onQuick, readonly = false }: { onQuick: (action?: string) => void; readonly?: boolean }) {
    const ref = useRef<HTMLInputElement>(null)
    const { undoing } = useGlobalUndoRedo({ daemonReadonly: readonly, searchInputRef: ref, openQuickCreate: onQuick })
    return (
      <>
        <input ref={ref} data-testid="field" />
        <output data-testid="undoing">{String(undoing)}</output>
      </>
    )
  }
  const keyDown = (init: KeyboardEventInit, target: Element | Window = window) => fireEvent.keyDown(target, init)

  it('Alt+N opens the menu, but T / P / U / B need Alt+Shift (Alt+T alone must stay inert)', () => {
    const onQuick = vi.fn()
    renderMusic(<Harness onQuick={onQuick} />)

    expect(keyDown({ key: 'n', code: 'KeyN', altKey: true })).toBe(false)
    expect(onQuick).toHaveBeenLastCalledWith('menu')

    onQuick.mockClear()
    expect(keyDown({ key: 't', code: 'KeyT', altKey: true })).toBe(true)
    expect(keyDown({ key: 'N', code: 'KeyN', altKey: true, shiftKey: true })).toBe(true)
    expect(onQuick).not.toHaveBeenCalled()

    for (const [code, action] of [['KeyT', 'task'], ['KeyP', 'topic'], ['KeyU', 'url'], ['KeyB', 'project']]) {
      keyDown({ key: code.slice(3), code, altKey: true, shiftKey: true })
      expect(onQuick).toHaveBeenLastCalledWith(action)
    }
  })

  it('ignores the Alt shortcuts while typing or when the daemon is read-only', () => {
    const onQuick = vi.fn()
    const { unmount } = renderMusic(<Harness onQuick={onQuick} />)
    keyDown({ key: 'n', code: 'KeyN', altKey: true }, screen.getByTestId('field'))
    expect(onQuick).not.toHaveBeenCalled()
    unmount()

    renderMusic(<Harness onQuick={onQuick} readonly />)
    keyDown({ key: 'n', code: 'KeyN', altKey: true })
    expect(onQuick).not.toHaveBeenCalled()
    // Read-only: ⌘Z is not even claimed, so the browser keeps its native behaviour.
    expect(keyDown({ key: 'z', metaKey: true })).toBe(true)
  })

  it('⌘Z / ⌘⇧Z walk the client undo stack, but never steal undo from a text field', async () => {
    renderMusic(<Harness onQuick={vi.fn()} />)
    const undoFn = vi.fn()
    const redoFn = vi.fn()
    useUndoStore.getState().push({ label: 'Rename', undo: undoFn, redo: redoFn })

    expect(keyDown({ key: 'z', metaKey: true }, screen.getByTestId('field'))).toBe(true)
    expect(undoFn).not.toHaveBeenCalled()

    expect(keyDown({ key: 'z', metaKey: true })).toBe(false)
    await waitFor(() => expect(undoFn).toHaveBeenCalledTimes(1))
    expect(toastTitles()).toContain('Undid: Rename')

    keyDown({ key: 'Z', ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(redoFn).toHaveBeenCalledTimes(1))
    expect(toastTitles()).toContain('Redid: Rename')

    keyDown({ key: 'z', metaKey: true, shiftKey: true })
    await waitFor(() => expect(toastTitles()).toContain('Nothing to redo'))
  })

  it('falls back to the server undo with a re-entrancy guard and a disabled-button signal', async () => {
    let release!: () => void
    const hold = new Promise<void>((resolve) => {
      release = resolve
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      await hold
      return new Response(JSON.stringify({ restored_count: 3 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    renderMusic(<Harness onQuick={vi.fn()} />)

    keyDown({ key: 'z', metaKey: true })
    keyDown({ key: 'z', metaKey: true })
    await waitFor(() => expect(screen.getByTestId('undoing')).toHaveTextContent('true'))
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/changes:undo')

    act(() => release())
    await waitFor(() => expect(screen.getByTestId('undoing')).toHaveTextContent('false'))
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(toastTitles()).toContain('Restored 3 items')
  })

  it('says "Nothing to undo" on a 404 with no banner', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'none' } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    renderMusic(<Harness onQuick={vi.fn()} />)
    keyDown({ key: 'z', metaKey: true })
    await waitFor(() => expect(toastTitles()).toContain('Nothing to undo'))
  })
})

describe('Phase 2B · track row metadata', () => {
  const played = TRACKS.map((track) =>
    track.asset_id === 'trk_1'
      ? {
          ...track,
          play_count: 12,
          last_played_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        }
      : track,
  )

  it('surfaces play_count, localized last_played_at, genre/year and codec/bitrate', async () => {
    mockAudioApi({ library: { ...LIBRARY, tracks: played } })
    renderMusic(<MusicPage />)
    const row = await screen.findByTestId('track-row-trk_1')

    expect(within(row).getByTestId('track-meta')).toHaveTextContent('12 plays · 2 d ago')
    expect(row).toHaveTextContent('Ambient · 2024')
    expect(row).toHaveTextContent('FLAC · 2800 kbps')
  })

  it('localizes the play history line in zh-CN', async () => {
    setStudioLocale('zh-CN')
    mockAudioApi({ library: { ...LIBRARY, tracks: played } })
    renderMusic(<MusicPage />)
    const row = await screen.findByTestId('track-row-trk_1')
    expect(within(row).getByTestId('track-meta')).toHaveTextContent('12 次播放 · 2 天前')
  })

  it('drops the history line for a never-played track instead of showing a placeholder', async () => {
    mockAudioApi()
    renderMusic(<MusicPage />)
    const row = await screen.findByTestId('track-row-trk_2')
    expect(within(row).queryByTestId('track-meta')).toBeNull()
  })
})

describe('Phase 2B · volume control', () => {
  const openSheet = () =>
    act(() => {
      player().playQueue([TRACKS[0]], 0, false)
      player().openSheet('player')
    })

  it('desktop: the Now Playing view carries a visible volume slider wired to the store', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet()

    const row = screen.getByTestId('player-volume')
    expect(row).toHaveAttribute('data-target', 'desktop')

    const slider = screen.getByRole('slider', { name: 'Volume' })
    expect(slider).toHaveAttribute('aria-valuetext', 'Volume 85%')
    fireEvent.change(slider, { target: { value: '40' } })
    expect(player().volume).toBeCloseTo(0.4, 2)

    const mute = screen.getByTestId('player-volume-mute')
    expect(mute).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(mute)
    expect(player().muted).toBe(true)
    expect(mute).toHaveAttribute('aria-pressed', 'true')
  })

  it('phone: the sheet owns a ≥44px volume row inside the player pane', () => {
    installMatchMedia(true)
    renderMusic(<NowPlayingSheet />)
    openSheet()

    const row = screen.getByTestId('player-volume')
    expect(row).toHaveAttribute('data-target', 'mobile')
    const slider = screen.getByRole('slider', { name: 'Volume' })
    expect(slider.className).toContain('h-11')
    const mute = screen.getByTestId('player-volume-mute')
    expect(mute.className).toContain('h-11')
    expect(mute.className).toContain('w-11')

    fireEvent.change(slider, { target: { value: '25' } })
    expect(player().volume).toBeCloseTo(0.25, 2)
  })
})

describe('Phase 2B · Now Playing sheet affordances', () => {
  const openSheet = (tab: 'player' | 'queue' = 'player') =>
    act(() => {
      player().playQueue([TRACKS[0], TRACKS[1], TRACKS[2]], 0, false)
      player().openSheet(tab)
    })

  it('labels the whole queue honestly instead of "Up next"', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet('queue')

    const heading = screen.getByTestId('queue-heading')
    expect(heading).toHaveTextContent('Queue')
    expect(heading).not.toHaveTextContent('Up next')
    expect(within(heading).getByText('3')).toBeInTheDocument()
    expect(within(screen.getByTestId('queue-list')).getAllByRole('button')).toHaveLength(3)
  })

  it('exposes a visible drag handle that dismisses the sheet on a downward swipe', () => {
    renderMusic(<NowPlayingSheet />)
    openSheet()

    const handle = screen.getByTestId('sheet-drag-handle')
    expect(handle).toHaveAttribute('title', 'Drag down to dismiss')
    expect(within(handle).getByTestId('sheet-grabber')).toBeInTheDocument()

    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 320 })
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 320 })
    expect(player().sheetOpen).toBe(false)
  })
})

describe('Phase 2B · spectrum analyser gating', () => {
  it('draws a centered peak envelope when paused and a continuous baseline for silence', () => {
    const ctx = {
      setTransform: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(),
      fill: vi.fn(), roundRect: vi.fn(), fillRect: vi.fn(),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    const view = (peaks: number[]) => <AudioSpectrumCanvas playing={false} currentTimeSec={0} durationSec={100} waveformPeaks={peaks} />
    const { rerender } = render(view([0.1, 0.2, 1]))
    const bars = ctx.roundRect.mock.calls
    expect(bars.length).toBeGreaterThan(24)
    expect(bars[0][3]).toBeLessThan(bars.at(-1)![3])
    for (const [, y, , h] of bars) expect(y + h / 2).toBeCloseTo(18)
    ctx.roundRect.mockClear()
    rerender(view([0, 0]))
    expect(ctx.roundRect).not.toHaveBeenCalled()
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 17, 264, 2)
  })

  const stubAnalyser = () => {
    const analyser = {
      frequencyBinCount: 512,
      fftSize: 1024,
      smoothingTimeConstant: 0.8,
      connect: vi.fn(),
      getByteFrequencyData: vi.fn(),
      getByteTimeDomainData: vi.fn(),
    }
    const ctx = {
      state: 'running',
      destination: {},
      createMediaElementSource: vi.fn(() => ({ connect: vi.fn() })),
      createAnalyser: vi.fn(() => analyser),
      resume: vi.fn(() => Promise.resolve()),
    }
    // Must be a constructible function (arrow fns cannot be `new`-ed).
    const AudioContextSpy = vi.fn(function (this: unknown) {
      return ctx
    })
    vi.stubGlobal('AudioContext', AudioContextSpy)
    return { AudioContextSpy, ctx }
  }

  const renderSpectrum = () =>
    renderMusic(
      <>
        <GlobalAudioEngine />
        <AudioSpectrumCanvas playing currentTimeSec={0} durationSec={200} waveformPeaks={[0.4, 0.6]} />
      </>,
    )

  it('renders from waveform peaks until a real user gesture, then attaches the analyser once', async () => {
    installMediaStub()
    mockAudioApi()
    const { AudioContextSpy } = stubAnalyser()
    renderSpectrum()
    act(() => player().playQueue([TRACKS[0]], 0, false))

    const visualizer = screen.getByTestId('audio-spectrum-visualizer')
    expect(visualizer).toHaveAttribute('data-source', 'peaks')
    expect(AudioContextSpy).not.toHaveBeenCalled()

    fireEvent.pointerDown(window)
    await waitFor(() =>
      expect(screen.getByTestId('audio-spectrum-visualizer')).toHaveAttribute('data-source', 'analyser'),
    )
    expect(AudioContextSpy).toHaveBeenCalledTimes(1)
  })

  it('never creates an AudioContext on a phone, even after a gesture', async () => {
    installMatchMedia(true)
    installMediaStub()
    mockAudioApi()
    const { AudioContextSpy } = stubAnalyser()
    renderSpectrum()
    act(() => player().playQueue([TRACKS[0]], 0, false))

    fireEvent.pointerDown(window)
    await act(async () => undefined)
    expect(AudioContextSpy).not.toHaveBeenCalled()
    expect(screen.getByTestId('audio-spectrum-visualizer')).toHaveAttribute('data-source', 'peaks')
  })
})
