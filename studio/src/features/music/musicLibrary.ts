import type {
  AudioAlbumDTO,
  AudioArtistDTO,
  AudioLibraryResponse,
  AudioPlaylistDTO,
  AudioTrackDTO,
} from '../../api/endpoints/audio'

export const MUSIC_TABS = ['songs', 'albums', 'artists', 'playlists'] as const
export type MusicTab = (typeof MUSIC_TABS)[number]

export function parseMusicTab(value: string | null | undefined): MusicTab {
  return (MUSIC_TABS as readonly string[]).includes(value ?? '') ? (value as MusicTab) : 'songs'
}

export const CREATIVE_ROLES = ['all', 'bgm', 'sfx', 'voiceover', 'ambient'] as const
export type CreativeRole = (typeof CREATIVE_ROLES)[number]
export type TrackCreativeRole = Exclude<CreativeRole, 'all'>

export function parseCreativeRole(value: string | null | undefined): CreativeRole {
  return (CREATIVE_ROLES as readonly string[]).includes(value ?? '')
    ? (value as CreativeRole)
    : 'all'
}

const VOICEOVER_RE =
  /\b(voiceover|voice-over|voice|vocal|spoken|speech|narration|narrator|podcast|dialogue|monologue|acapella|a cappella|adr)\b|人声|独白|旁白|配音|播客|对白/i
const SFX_RE =
  /\b(sfx|foley|whoosh|impact|riser|stinger|transition|ui|click|chime|glitch|boom|hit|swish|fx)\b|音效|转场|拟音/i
const AMBIENT_RE =
  /\b(ambient|ambience|drone|atmosphere|atmospheric|soundscape|field|nature|rain|wind|ocean|room tone|bed|pad|chill|meditation|lofi|lo-fi)\b|环境|氛围|声景|白噪音|白噪声|自然/i
const SFX_MAX_DURATION_MS = 15_000

/** Classifies an audio track into its creator-crate role by tags, genre, and clip duration. */
export function classifyTrackRole(track: AudioTrackDTO): TrackCreativeRole {
  const meta = `${track.genre ?? ''} ${(track.tags ?? []).join(' ')}`
  if (VOICEOVER_RE.test(meta)) return 'voiceover'
  if (SFX_RE.test(meta)) return 'sfx'
  if (track.duration_ms > 0 && track.duration_ms <= SFX_MAX_DURATION_MS) return 'sfx'
  if (AMBIENT_RE.test(meta)) return 'ambient'
  return 'bgm'
}

/** Returns the most frequent creative role among a container's tracks, or null if empty. */
export function dominantRoleForTracks(tracks: readonly AudioTrackDTO[]): TrackCreativeRole | null {
  if (tracks.length === 0) return null
  const counts: Record<TrackCreativeRole, number> = { bgm: 0, sfx: 0, voiceover: 0, ambient: 0 }
  for (const track of tracks) counts[classifyTrackRole(track)] += 1
  let winner: TrackCreativeRole = 'bgm'
  let max = -1
  for (const role of ['bgm', 'sfx', 'voiceover', 'ambient'] as const) {
    if (counts[role] > max) {
      max = counts[role]
      winner = role
    }
  }
  return winner
}

export function countCreativeRoles(tracks: readonly AudioTrackDTO[]): Record<CreativeRole, number> {
  const counts: Record<CreativeRole, number> = {
    all: tracks.length,
    bgm: 0,
    sfx: 0,
    voiceover: 0,
    ambient: 0,
  }
  for (const track of tracks) counts[classifyTrackRole(track)] += 1
  return counts
}

/** An album / artist / playlist, tagged so callers never have to sniff properties. */
export type MusicEntity =
  | { kind: 'album'; item: AudioAlbumDTO }
  | { kind: 'artist'; item: AudioArtistDTO }
  | { kind: 'playlist'; item: AudioPlaylistDTO }

export type TrackIndex = ReadonlyMap<string, AudioTrackDTO>

export function indexTracks(tracks: readonly AudioTrackDTO[]): TrackIndex {
  return new Map(tracks.map((track) => [track.asset_id, track]))
}

/** Resolves ids to tracks, preserving the order of `ids` (playlist order matters) and dropping unknowns. */
export function resolveTracks(ids: readonly string[], index: TrackIndex): AudioTrackDTO[] {
  const out: AudioTrackDTO[] = []
  for (const id of ids) {
    const track = index.get(id)
    if (track) out.push(track)
  }
  return out
}

export interface LibraryView {
  tracks: AudioTrackDTO[]
  albums: AudioAlbumDTO[]
  artists: AudioArtistDTO[]
  playlists: AudioPlaylistDTO[]
}

/** With `hiresOnly` and `role`, every tab narrows consistently: containers stay when they hold >= 1 matching track. */
export function viewLibrary(
  library: AudioLibraryResponse,
  index: TrackIndex,
  hiresOnly: boolean,
  role: CreativeRole = 'all',
): LibraryView {
  if (!hiresOnly && role === 'all') {
    return {
      tracks: library.tracks,
      albums: library.albums,
      artists: library.artists,
      playlists: library.playlists,
    }
  }
  const matchesTrack = (track: AudioTrackDTO) =>
    (!hiresOnly || track.is_hires) && (role === 'all' || classifyTrackRole(track) === role)
  const hasMatch = (ids: readonly string[]) =>
    ids.some((id) => {
      const track = index.get(id)
      return track ? matchesTrack(track) : false
    })
  return {
    tracks: library.tracks.filter(matchesTrack),
    albums: library.albums.filter((album) => {
      if (role === 'all' && hiresOnly && album.is_hires) return true
      return hasMatch(album.track_ids)
    }),
    artists: library.artists.filter((artist) => hasMatch(artist.track_ids)),
    playlists: library.playlists.filter((playlist) => hasMatch(playlist.track_ids)),
  }
}

export function findEntity(
  library: AudioLibraryResponse,
  tab: MusicTab,
  id: string | null,
): MusicEntity | null {
  if (!id) return null
  if (tab === 'albums') {
    const item = library.albums.find((album) => album.id === id)
    return item ? { kind: 'album', item } : null
  }
  if (tab === 'artists') {
    const item = library.artists.find((artist) => artist.id === id)
    return item ? { kind: 'artist', item } : null
  }
  if (tab === 'playlists') {
    const item = library.playlists.find((playlist) => playlist.id === id)
    return item ? { kind: 'playlist', item } : null
  }
  return null
}

export function entityTracks(entity: MusicEntity, index: TrackIndex): AudioTrackDTO[] {
  return resolveTracks(entity.item.track_ids, index)
}

export interface DiscGroup {
  /** 0 means "single disc, render without a heading". */
  disc: number
  tracks: AudioTrackDTO[]
}

/** Groups album tracks by disc and orders them by track number; unknown numbers keep source order, last. */
export function groupByDisc(tracks: readonly AudioTrackDTO[]): DiscGroup[] {
  if (tracks.length === 0) return []
  const ordered = tracks
    .map((track, position) => ({ track, position }))
    .sort((a, b) => {
      const disc = (a.track.disc_num || 1) - (b.track.disc_num || 1)
      if (disc !== 0) return disc
      const an = a.track.track_num > 0 ? a.track.track_num : Number.MAX_SAFE_INTEGER
      const bn = b.track.track_num > 0 ? b.track.track_num : Number.MAX_SAFE_INTEGER
      return an !== bn ? an - bn : a.position - b.position
    })
    .map((entry) => entry.track)

  const groups = new Map<number, AudioTrackDTO[]>()
  for (const track of ordered) {
    const disc = track.disc_num || 1
    groups.set(disc, [...(groups.get(disc) ?? []), track])
  }
  if (groups.size === 1) return [{ disc: 0, tracks: ordered }]
  return [...groups.entries()].map(([disc, list]) => ({ disc, tracks: list }))
}

/** Moves one element; out-of-range indexes are clamped and a no-op returns the same contents. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  if (from < 0 || from >= next.length) return next
  const target = Math.min(Math.max(to, 0), next.length - 1)
  const [moved] = next.splice(from, 1)
  next.splice(target, 0, moved)
  return next
}

export function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/** The cards for a non-"songs" tab. */
export function entitiesFor(tab: MusicTab, view: LibraryView): MusicEntity[] {
  if (tab === 'albums') return view.albums.map((item) => ({ kind: 'album', item }))
  if (tab === 'artists') return view.artists.map((item) => ({ kind: 'artist', item }))
  if (tab === 'playlists') return view.playlists.map((item) => ({ kind: 'playlist', item }))
  return []
}

function albumLastPlayed(album: AudioAlbumDTO, index: TrackIndex): number {
  let latest = 0
  for (const id of album.track_ids) {
    const raw = index.get(id)?.last_played_at
    if (!raw) continue
    const ts = Date.parse(raw)
    if (Number.isFinite(ts) && ts > latest) latest = ts
  }
  return latest
}

function albumPlayCount(album: AudioAlbumDTO, index: TrackIndex): number {
  let total = 0
  for (const id of album.track_ids) total += index.get(id)?.play_count ?? 0
  return total
}

export function sortRecentAlbums(
  albums: readonly AudioAlbumDTO[],
  index: TrackIndex,
  limit = 8,
): AudioAlbumDTO[] {
  return [...albums]
    .sort((a, b) => {
      const diff = albumLastPlayed(b, index) - albumLastPlayed(a, index)
      if (diff !== 0) return diff
      return albumPlayCount(b, index) - albumPlayCount(a, index)
    })
    .slice(0, limit)
}

export function pickFeaturedAudio(
  library: AudioLibraryResponse,
  index: TrackIndex,
  currentTrack: AudioTrackDTO | null,
): {
  album: AudioAlbumDTO | null
  track: AudioTrackDTO | null
  hasHistory: boolean
} {
  if (currentTrack) {
    const album = library.albums.find((a) => a.track_ids.includes(currentTrack.asset_id)) ?? null
    return { album, track: currentTrack, hasHistory: true }
  }
  const playedTracks = library.tracks
    .filter((tr) => Boolean(tr.last_played_at))
    .sort((a, b) => Date.parse(b.last_played_at ?? '') - Date.parse(a.last_played_at ?? ''))
  if (playedTracks.length > 0) {
    const latest = playedTracks[0]
    const album = library.albums.find((a) => a.track_ids.includes(latest.asset_id)) ?? null
    return { album, track: latest, hasHistory: true }
  }
  const album = library.albums[0] ?? null
  const track =
    (album ? resolveTracks(album.track_ids, index)[0] : undefined) ?? library.tracks[0] ?? null
  return { album, track, hasHistory: false }
}
