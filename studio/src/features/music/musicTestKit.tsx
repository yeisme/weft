import { readFileSync } from 'node:fs'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import type {
  AudioAlbumDTO,
  AudioArtistDTO,
  AudioLibraryResponse,
  AudioPlaylistDTO,
  AudioTrackDTO,
} from '../../api/endpoints/audio'
import { MusicRail } from '../../app/rail/MusicRail'
import { setStudioLocale } from '../../i18n'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { MusicPage } from './MusicPage'

// ── Fixtures ─────────────────────────────────────────────────────────────────

export const LRC = [
  '[00:05.00]First line',
  '[00:10.00]Second line',
  '[00:15.00]Third line',
  '[00:20.00]Fourth line',
  '[00:25.00]Fifth line',
].join('\n')

export function makeTrack(id: string, overrides: Partial<AudioTrackDTO> = {}): AudioTrackDTO {
  return {
    asset_id: id,
    title: `Track ${id}`,
    artist: 'Aurora Vale',
    album: 'Night Signals',
    album_artist: 'Aurora Vale',
    track_num: 1,
    disc_num: 1,
    genre: 'Ambient',
    release_year: 2024,
    codec: 'flac',
    sample_rate: 96_000,
    bit_depth: 24,
    bitrate_kbps: 2800,
    channels: 2,
    is_hires: false,
    duration_ms: 200_000,
    audio_url: `/media/${id}.flac`,
    accent_color: '#c26a3d',
    waveform_peaks: [],
    lyrics_lrc: '',
    play_count: 0,
    last_position_ms: 0,
    rating: 0,
    tags: [],
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export const TRACKS: AudioTrackDTO[] = [
  makeTrack('trk_1', {
    title: 'Glass Harbor',
    track_num: 1,
    is_hires: true,
    lyrics_lrc: LRC,
    synced_devices: ['DESKTOP'],
  }),
  makeTrack('trk_2', { title: 'Low Tide Radio', track_num: 2 }),
  makeTrack('trk_3', { title: 'Paper Lanterns', disc_num: 2, track_num: 1, is_hires: true }),
  makeTrack('trk_4', {
    title: 'Copper Rain',
    artist: 'Kei Ono',
    album: 'Field Notes',
    album_artist: 'Kei Ono',
    accent_color: '#3d7ac2',
  }),
  makeTrack('trk_5', {
    title: 'Quiet Static',
    artist: 'Kei Ono',
    album: 'Field Notes',
    album_artist: 'Kei Ono',
    track_num: 2,
    accent_color: '#3d7ac2',
  }),
]

export const ALBUMS: AudioAlbumDTO[] = [
  {
    id: 'alb_1',
    name: 'Night Signals',
    artist: 'Aurora Vale',
    year: 2024,
    accent_color: '#c26a3d',
    track_ids: ['trk_1', 'trk_2', 'trk_3'],
    track_count: 3,
    total_duration_ms: 600_000,
    is_hires: true,
  },
  {
    id: 'alb_2',
    name: 'Field Notes',
    artist: 'Kei Ono',
    year: 2023,
    accent_color: '#3d7ac2',
    track_ids: ['trk_4', 'trk_5'],
    track_count: 2,
    total_duration_ms: 400_000,
    is_hires: false,
  },
]

export const ARTISTS: AudioArtistDTO[] = [
  {
    id: 'art_1',
    name: 'Aurora Vale',
    accent_color: '#c26a3d',
    album_count: 1,
    track_count: 3,
    track_ids: ['trk_1', 'trk_2', 'trk_3'],
  },
  {
    id: 'art_2',
    name: 'Kei Ono',
    accent_color: '#3d7ac2',
    album_count: 1,
    track_count: 2,
    track_ids: ['trk_4', 'trk_5'],
  },
]

export const PLAYLIST: AudioPlaylistDTO = {
  id: 'pl_1',
  name: 'Late Night',
  description: 'After-hours rotation',
  accent_color: '#6b8f71',
  track_ids: ['trk_3', 'trk_1'],
  track_count: 2,
  total_duration_ms: 400_000,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

export const LIBRARY: AudioLibraryResponse = {
  tracks: TRACKS,
  albums: ALBUMS,
  artists: ARTISTS,
  playlists: [PLAYLIST],
  synced_devices: ['DESKTOP'],
  hires_count: 2,
}

// ── Fetch router ─────────────────────────────────────────────────────────────

export interface ApiCall {
  url: string
  method: string
  body?: Record<string, unknown>
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

interface MockApiOptions {
  library?: AudioLibraryResponse
  /** Return a Response to short-circuit a request (e.g. a 500); return undefined to fall through. */
  override?: (call: ApiCall) => Response | undefined
}

/** Routes /api/v1/audio/* to in-memory fixtures and records every call. Everything else is `{ items: [] }`. */
export function mockAudioApi({ library = LIBRARY, override }: MockApiOptions = {}): ApiCall[] {
  const calls: ApiCall[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const call: ApiCall = {
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    const custom = override?.(call)
    if (custom) return custom

    const { url, method, body } = call
    if (url === '/api/v1/audio/library') return json(library)
    const track = /^\/api\/v1\/audio\/tracks\/([^/:]+)(:play)?$/.exec(url)
    if (track) {
      const found = library.tracks.find((candidate) => candidate.asset_id === track[1])
      return json({ ...found, ...(method === 'PATCH' ? body : {}) })
    }
    if (url === '/api/v1/audio/playlists' && method === 'POST') {
      return json({ ...PLAYLIST, id: 'pl_new', ...body, track_count: (body?.track_ids as string[])?.length ?? 0 })
    }
    const playlist = /^\/api\/v1\/audio\/playlists\/([^/]+)(\/items)?$/.exec(url)
    if (playlist) {
      if (method === 'DELETE') return json({ deleted: playlist[1] })
      const base = library.playlists.find((candidate) => candidate.id === playlist[1]) ?? PLAYLIST
      return json({ ...base, ...body })
    }
    // The Agent sheet lies over every page and asks for these.
    if (url === '/api/v1/research/settings') return json({ auto: true, agent_id: '', provider_id: '', model: '', limits: { max_pages: 10, max_searches: 2, max_minutes: 5 }, choices: [] })
    return json({ items: [] })
  })
  return calls
}

// ── Rendering ────────────────────────────────────────────────────────────────

/** Renders the current URL so tests can assert deep-link / back-button behaviour. */
function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>
}

/** The page with its side bar, as the shell shows them. */
export function Music() {
  return <><MusicRail /><MusicPage /></>
}

/** Does to a song what its menu offers. */
export async function onTrack(title: string, what: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Track actions: ${title}` }))
  fireEvent.click(await screen.findByRole('menuitem', { name: what }))
}

export function renderMusic(
  ui: ReactElement,
  { route = '/music', client }: { route?: string; client?: QueryClient } = {},
) {
  const qc = client ?? createStudioQueryClient()
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[route]}>
          {ui}
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  }
}

// ── Environment stubs ────────────────────────────────────────────────────────

/** Fresh stores + English copy. Call from `beforeEach`. */
export function resetWorld() {
  localStorage.clear()
  setStudioLocale('en')
  useAudioPlayerStore.getState().stopAndClear()
  useAudioPlayerStore.setState({
    playbackRate: 1,
    eqPreset: 'flat',
    shuffle: false,
    repeat: 'all',
    sheetTab: 'player',
    volume: 0.85,
    muted: false,
  })
  useUndoStore.getState().clear()
  useUIStore.setState({
    toasts: [],
    daemonReadonly: false,
    authLocked: false,
    quickCreateOpen: false,
    leftDrawerPeeking: false,
    sidebarCollapsed: false,
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorTab: 'details',
  })
}

/** jsdom has no media pipeline: give `<audio>` a tiny paused/playing state machine and spy on it. */
export function installMediaStub() {
  const paused = new WeakMap<HTMLMediaElement, boolean>()
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    return paused.get(this) ?? true
  })
  const play = vi
    .spyOn(HTMLMediaElement.prototype, 'play')
    .mockImplementation(function (this: HTMLMediaElement) {
      paused.set(this, false)
      return Promise.resolve()
    })
  const pause = vi
    .spyOn(HTMLMediaElement.prototype, 'pause')
    .mockImplementation(function (this: HTMLMediaElement) {
      paused.set(this, true)
    })
  // HTML spec, "media element load algorithm": a (re)load pauses the element and rewinds it.
  const load = vi
    .spyOn(HTMLMediaElement.prototype, 'load')
    .mockImplementation(function (this: HTMLMediaElement) {
      paused.set(this, true)
      this.currentTime = 0
    })
  return { play, pause, load }
}

type MediaQueryListener = () => void

/** Controllable `window.matchMedia`. `mobile` answers the `(max-width: 767px)` query. */
export function installMatchMedia(mobile: boolean) {
  let matches = mobile
  const listeners = new Set<MediaQueryListener>()
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return query.includes('max-width: 767px') ? matches : false
      },
      media: query,
      addEventListener: (_: string, listener: MediaQueryListener) => listeners.add(listener),
      removeEventListener: (_: string, listener: MediaQueryListener) => listeners.delete(listener),
    }),
  })
  return {
    set(next: boolean) {
      matches = next
      listeners.forEach((listener) => listener())
    },
    uninstall() {
      Reflect.deleteProperty(window, 'matchMedia')
    },
  }
}

/** Resolve the actual layer in jsdom, where Tailwind utilities are not evaluated. */
export function zIndexOf(element: Element): number {
  const token = /(?:^|\s)z-\[var\((--z-[a-z-]+)\)\]/.exec(element.className)?.[1]
  if (!token) throw new Error('Missing named layer on ' + element.className)
  const css = readFileSync('src/styles/paperTokens.css', 'utf8')
  const value = new RegExp(token + ':\\s*(\\d+);').exec(css)?.[1]
  if (!value) throw new Error('Undefined layer ' + token)
  return Number(value)
}
