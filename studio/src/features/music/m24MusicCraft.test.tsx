import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioAlbumDTO, AudioLibraryResponse, AudioTrackDTO } from '../../api/endpoints/audio'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentLayer } from '../ai/layer/AgentLayer'
import { registerBuildDocInserter } from '../build/buildDocInsert'
import { MusicCoverArt } from './MusicCoverArt'
import { classifyTrackRole } from './musicLibrary'
import { MusicPage } from './MusicPage'
import { installMatchMedia, makeTrack, mockAudioApi, renderMusic, resetWorld } from './musicTestKit'

const MIXED_TRACKS: AudioTrackDTO[] = [
  makeTrack('trk_bgm', {
    title: 'Neon Horizon',
    artist: 'Kai Lin',
    album: 'Mainframe Score',
    genre: 'Electronic',
    tags: ['bgm', 'cinematic'],
    duration_ms: 185_000,
    is_hires: true,
    accent_color: '#b85c38',
  }),
  makeTrack('trk_sfx', {
    title: 'Glitch Whoosh 04',
    artist: 'Studio Foley',
    album: 'Transition Pack',
    genre: 'SFX',
    tags: ['whoosh', 'transition'],
    duration_ms: 4_200,
    is_hires: false,
    accent_color: '#2e6f95',
  }),
  makeTrack('trk_vo', {
    title: 'Opening Monologue Take 2',
    artist: 'Mira Chen',
    album: 'Narration Reels',
    genre: 'Spoken',
    tags: ['voiceover'],
    duration_ms: 12_000,
    is_hires: false,
    accent_color: '#6b8f71',
  }),
  makeTrack('trk_amb', {
    title: 'Rain On Studio Roof',
    artist: 'Field Archive',
    album: 'Atmospheres',
    genre: 'Ambient',
    tags: ['soundscape'],
    duration_ms: 240_000,
    is_hires: true,
    accent_color: '#5b6d92',
  }),
]

const MIXED_ALBUMS: AudioAlbumDTO[] = [
  {
    id: 'alb_bgm',
    name: 'Mainframe Score',
    artist: 'Kai Lin',
    year: 2025,
    accent_color: '#b85c38',
    track_ids: ['trk_bgm'],
    track_count: 1,
    total_duration_ms: 185_000,
    is_hires: true,
  },
  {
    id: 'alb_sfx',
    name: 'Transition Pack',
    artist: 'Studio Foley',
    year: 2025,
    accent_color: '#2e6f95',
    track_ids: ['trk_sfx'],
    track_count: 1,
    total_duration_ms: 4_200,
    is_hires: false,
  },
]

const MIXED_LIBRARY: AudioLibraryResponse = {
  tracks: MIXED_TRACKS,
  albums: MIXED_ALBUMS,
  artists: [
    {
      id: 'art_1',
      name: 'Kai Lin',
      accent_color: '#b85c38',
      album_count: 1,
      track_count: 1,
      track_ids: ['trk_bgm'],
    },
    {
      id: 'art_2',
      name: 'Studio Foley',
      accent_color: '#2e6f95',
      album_count: 1,
      track_count: 1,
      track_ids: ['trk_sfx'],
    },
  ],
  playlists: [
    {
      id: 'pl_1',
      name: 'Creator Cut',
      description: 'Video edit crate',
      accent_color: '#6b8f71',
      track_ids: ['trk_bgm', 'trk_sfx'],
      track_count: 2,
      total_duration_ms: 189_200,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ],
  synced_devices: ['DESKTOP'],
  hires_count: 2,
}

beforeEach(() => {
  resetWorld()
  useUIStore.setState({
    activeBuildDocument: null,
    stagedDispatch: null,
    dispatchingTaskId: null,
    agentContextPrompt: null,
    selectedAssetId: null,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'matchMedia')
})

describe('M24 Music Craft · Soundtrack & Audio Crate', () => {
  it('classifies tracks into bgm / sfx / voiceover / ambient accurately', () => {
    expect(classifyTrackRole(MIXED_TRACKS[0])).toBe('bgm')
    expect(classifyTrackRole(MIXED_TRACKS[1])).toBe('sfx')
    // Short duration voiceover keeps voiceover role instead of falling into sfx.
    expect(classifyTrackRole(MIXED_TRACKS[2])).toBe('voiceover')
    expect(classifyTrackRole(MIXED_TRACKS[3])).toBe('ambient')
    // Unlabeled short clip <= 15s falls back to sfx.
    expect(
      classifyTrackRole(makeTrack('short_1', { genre: 'Unknown', tags: [], duration_ms: 8_500 })),
    ).toBe('sfx')
  })

  it('positions /music as Soundtrack & Audio Crate in both en and zh-CN', async () => {
    mockAudioApi({ library: MIXED_LIBRARY })
    renderMusic(<MusicPage />)

    expect(await screen.findByText('Soundtrack & Audio Crate')).toBeInTheDocument()
    expect(screen.getByTestId('music-crate-subtitle')).toHaveTextContent(/@audio cues/i)

    act(() => setStudioLocale('zh-CN'))
    expect(screen.getByText('创作声景与配乐库')).toBeInTheDocument()
    expect(screen.getByTestId('music-crate-subtitle')).toHaveTextContent(/Build 文档/)
  })

  it('filters songs and albums with the Creative Role Filter Strip alongside Hi-Res', async () => {
    mockAudioApi({ library: MIXED_LIBRARY })
    renderMusic(<MusicPage />)

    await screen.findByTestId('music-role-filter-strip')
    expect(screen.getByTestId('music-role-all')).toHaveTextContent(/All\s*4/)
    expect(screen.getByTestId('music-role-sfx')).toHaveTextContent(/Transition SFX\s*1/)

    fireEvent.click(screen.getByTestId('music-role-sfx'))
    expect(screen.getAllByTestId(/^track-row-/).map((el) => el.dataset.testid)).toEqual([
      'track-row-trk_sfx',
    ])
    expect(screen.getByTestId('music-tab-albums')).toHaveTextContent(/Albums\s*1/)

    fireEvent.click(screen.getByTestId('music-tab-albums'))
    expect(screen.getByTestId('music-card-alb_sfx')).toBeInTheDocument()
    expect(screen.queryByTestId('music-card-alb_bgm')).toBeNull()

    fireEvent.click(screen.getByTestId('music-role-all'))
    fireEvent.click(screen.getByTestId('music-hires-toggle'))
    expect(screen.getByTestId('music-role-bgm')).toHaveTextContent(/Video BGM\s*1/)
    expect(screen.getByTestId('music-role-sfx')).toHaveTextContent(/Transition SFX\s*0/)
  })

  it('renders crafted tonal SVG cover art without bare ♫ glyphs and supports bitmap images', () => {
    const { container, rerender } = renderMusic(
      <MusicCoverArt seed="trk_bgm" accentColor="#b85c38" peaks={[0.2, 0.8, 0.5]} />,
    )
    const art = screen.getByTestId('music-cover-art')
    expect(art).toHaveAttribute('data-variant', 'tonal')
    expect(container.textContent).not.toContain('♫')
    expect(art.querySelectorAll('circle').length).toBeGreaterThanOrEqual(2)
    expect(art.querySelectorAll('rect').length).toBe(16)

    rerender(<MusicCoverArt seed="trk_bgm" coverUrl="/covers/neon.jpg" />)
    expect(screen.getByTestId('music-cover-art')).toHaveAttribute('data-variant', 'image')
    expect(screen.getByTestId('music-cover-art').querySelector('img')).toHaveAttribute(
      'src',
      '/covers/neon.jpg',
    )
  })

  it('inserts @audio cue into open Build doc or copies Markdown cue when Build is closed', async () => {
    mockAudioApi({ library: MIXED_LIBRARY })
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    const { qc } = renderMusic(<MusicPage />)

    await screen.findByTestId('music-soundstage')
    expect(screen.getByTestId('listen-now-role')).toHaveTextContent('BGM')
    expect(screen.getByTestId('listen-now-duration')).toHaveTextContent('3:05')

    // Case 1: no Build doc open, cached building project gives contextual copy toast
    qc.setQueryData(queryKeys.projectsAll, {
      items: [{ id: 'prj_1', title: 'Launch Reel', stage: 'building' }],
    })
    fireEvent.click(screen.getByTestId('listen-now-insert-doc'))
    await waitFor(() =>
      expect(copySpy).toHaveBeenCalledWith('@[Neon Horizon](weft://asset/trk_bgm)'),
    )
    expect(useUIStore.getState().toasts.map((toast) => toast.title)).toContain(
      'Copied @audio cue for “Launch Reel” — paste in Build editor',
    )

    // Case 2: active Build doc mounted -> inserts directly into editor
    const inserted: string[] = []
    const unregister = registerBuildDocInserter('prj_1', (md) => {
      inserted.push(md)
      return 'inserted'
    })
    act(() => {
      useUIStore.setState({
        activeBuildDocument: {
          projectId: 'prj_1',
          title: 'Launch Reel',
          frontmatterEntries: [],
          linkedAssetsCount: 0,
        },
      })
    })
    fireEvent.click(screen.getByTestId('track-quote-trk_sfx'))
    expect(inserted).toEqual(['@[Glitch Whoosh 04](weft://asset/trk_sfx)'])
    expect(useUIStore.getState().toasts.map((toast) => toast.title)).toContain(
      'Inserted @audio cue into “Launch Reel”',
    )
    unregister()
  })

  it('opens the Agent with the track staged, and sends nothing by itself, on Score with Agent', async () => {
    const calls = mockAudioApi({ library: MIXED_LIBRARY })
    renderMusic(<><MusicPage /><AgentLayer stageRef={{ current: null }} /></>)

    fireEvent.click(await screen.findByTestId('listen-now-send-agent'))

    const staged = await screen.findByTestId('dispatch-confirm-bar')
    expect(staged).toHaveTextContent('Neon Horizon')
    const words = screen.getByTestId('dispatch-prompt') as HTMLTextAreaElement
    expect(words.value).toContain('@Neon Horizon')
    expect(within(staged).getByTestId('composer-inline-mention')).toHaveTextContent('@Neon Horizon')
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
    // Cancelling leaves the same words in the box, to be sent as an ordinary message.
    fireEvent.click(within(staged).getByRole('button', { name: 'Cancel (Esc)' }))
    await waitFor(() => expect((screen.getByTestId('floating-agent-input') as HTMLTextAreaElement).value).toContain('Neon Horizon'))
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('shows creative-role pills and quick-quote @ controls on track rows and cards', async () => {
    mockAudioApi({ library: MIXED_LIBRARY })
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    renderMusic(<MusicPage />)

    const sfxRow = await screen.findByTestId('track-row-trk_sfx')
    expect(within(sfxRow).getByTestId('track-role-badge')).toHaveTextContent('SFX')
    expect(within(sfxRow).getByTestId('track-quote-trk_sfx')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('music-tab-albums'))
    const card = await screen.findByTestId('music-card-alb_sfx')
    expect(within(card).getByTestId('card-role-badge')).toHaveTextContent('SFX')

    fireEvent.click(screen.getByTestId('music-card-quote-alb_sfx'))
    await waitFor(() =>
      expect(copySpy).toHaveBeenCalledWith('@[Glitch Whoosh 04](weft://asset/trk_sfx)'),
    )

    // Mobile view hides desktop row quote button to keep zero horizontal overflow.
    cleanup()
    installMatchMedia(true)
    mockAudioApi({ library: MIXED_LIBRARY })
    renderMusic(<MusicPage />)
    await screen.findByTestId('track-row-trk_sfx')
    expect(screen.queryByTestId('track-quote-trk_sfx')).toBeNull()
  })
})
