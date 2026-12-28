import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioAlbumDTO, AudioLibraryResponse, AudioTrackDTO } from '../../api/endpoints/audio'
import { host } from '../../host'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentLayer } from '../ai/layer/AgentLayer'
import { registerBuildDocInserter } from '../build/buildDocInsert'
import { MusicCoverArt } from './MusicCoverArt'
import { classifyTrackRole } from './musicLibrary'
import { MusicPage } from './MusicPage'
import { Music, makeTrack, mockAudioApi, onTrack, renderMusic, resetWorld } from './musicTestKit'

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

describe('music for somebody who makes films', () => {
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

  it('offers only the kinds of sound there are, and narrows songs and albums by them', async () => {
    mockAudioApi({ library: MIXED_LIBRARY })
    renderMusic(<Music />)

    expect(await screen.findByTestId('music-role-all')).toHaveTextContent(/All\s*4/)
    expect(screen.getByTestId('music-role-sfx')).toHaveTextContent(/Effects\s*1/)

    fireEvent.click(screen.getByTestId('music-role-sfx'))
    expect(screen.getAllByTestId(/^track-row-/).map((el) => el.dataset.testid)).toEqual(['track-row-trk_sfx'])
    fireEvent.click(screen.getByTestId('music-rail-albums'))
    expect(await screen.findByTestId('music-card-alb_sfx')).toBeInTheDocument()
    expect(screen.queryByTestId('music-card-alb_bgm')).toBeNull()

    fireEvent.click(screen.getByTestId('music-role-all'))
    fireEvent.click(screen.getByTestId('music-hires-toggle'))
    expect(screen.getByTestId('music-role-bgm')).toHaveTextContent(/Score\s*1/)
    // Nothing in Hi-Res is an effect, so there is no such kind any more.
    expect(screen.queryByTestId('music-role-sfx')).toBeNull()
  })

  it('says of a song what it is, unless it is music like the rest', async () => {
    mockAudioApi({ library: MIXED_LIBRARY })
    renderMusic(<Music />)
    expect(within(await screen.findByTestId('track-row-trk_sfx')).getByTestId('track-role')).toHaveTextContent('Effect')
    expect(within(screen.getByTestId('track-row-trk_bgm')).queryByTestId('track-role')).toBeNull()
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

    await screen.findByTestId('track-row-trk_bgm')

    // Case 1: no Build doc open, cached building project gives contextual copy toast
    qc.setQueryData(queryKeys.projectsAll, {
      items: [{ id: 'prj_1', title: 'Launch Reel', stage: 'building' }],
    })
    await onTrack('Neon Horizon', 'Quote in the document')
    await waitFor(() =>
      expect(copySpy).toHaveBeenCalledWith('@[Neon Horizon](weft://asset/trk_bgm)'),
    )
    expect(useUIStore.getState().toasts.map((toast) => toast.title)).toContain(
      'Copied. Paste it into “Launch Reel”.',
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
    await onTrack('Glitch Whoosh 04', 'Quote in the document')
    expect(inserted).toEqual(['@[Glitch Whoosh 04](weft://asset/trk_sfx)'])
    expect(useUIStore.getState().toasts.map((toast) => toast.title)).toContain(
      'Quoted in “Launch Reel”',
    )
    unregister()
  })

  it('puts a first sentence about the track into the box, and sends nothing by itself, on Score with Agent', async () => {
    const calls = mockAudioApi({ library: MIXED_LIBRARY })
    renderMusic(<><MusicPage /><AgentLayer stageRef={{ current: null }} /></>)

    await onTrack('Neon Horizon', 'Ask the assistant to score with it')

    const box = screen.getByTestId('floating-agent-input') as HTMLTextAreaElement
    await waitFor(() => expect(box.value).toContain('Neon Horizon'))
    expect(box.value).toMatch(/^I want to score a video with/)
    expect(screen.getByTestId('composer-inline-mention')).toHaveTextContent('@Neon Horizon')
    expect(box).toHaveFocus()
    // It is a message like any other: no task is made up that could not be found later.
    expect(screen.queryByTestId('dispatch-confirm-bar')).toBeNull()
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('quotes the first song of an album from the menu of its cover', async () => {
    mockAudioApi({ library: MIXED_LIBRARY })
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    renderMusic(<Music />, { route: '/music?tab=albums' })
    fireEvent.contextMenu(await screen.findByTestId('music-card-alb_sfx'))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Quote in the document' }))
    await waitFor(() => expect(copySpy).toHaveBeenCalledWith('@[Glitch Whoosh 04](weft://asset/trk_sfx)'))
  })
})
