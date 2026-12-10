import { queryOptions } from '@tanstack/react-query'
import { encodePathSegment, request } from '../client'

export interface AudioTrackDTO {
  asset_id: string
  title: string
  artist: string
  album: string
  album_artist: string
  track_num: number
  disc_num: number
  genre: string
  release_year: number
  codec: string
  sample_rate: number
  bit_depth: number
  bitrate_kbps: number
  channels: number
  is_hires: boolean
  duration_ms: number
  cover_asset_id?: string
  cover_url?: string
  audio_url: string
  accent_color: string
  palette?: string[]
  waveform_peaks: number[]
  lyrics_lrc: string
  play_count: number
  last_position_ms: number
  last_played_at?: string
  rating: number
  tags: string[]
  synced_devices?: string[]
  updated_at: string
}

export interface AudioAlbumDTO {
  id: string
  name: string
  artist: string
  year: number
  cover_url?: string
  accent_color: string
  track_ids: string[]
  track_count: number
  total_duration_ms: number
  is_hires: boolean
}

export interface AudioArtistDTO {
  id: string
  name: string
  cover_url?: string
  accent_color: string
  album_count: number
  track_count: number
  track_ids: string[]
}

export interface AudioPlaylistDTO {
  id: string
  name: string
  description: string
  cover_asset_id?: string
  cover_url?: string
  accent_color: string
  track_ids: string[]
  track_count: number
  total_duration_ms: number
  created_at: string
  updated_at: string
}

export interface AudioLibraryResponse {
  tracks: AudioTrackDTO[]
  albums: AudioAlbumDTO[]
  artists: AudioArtistDTO[]
  playlists: AudioPlaylistDTO[]
  synced_devices: string[]
  hires_count: number
}

export interface PatchAudioTrackRequest {
  title?: string
  artist?: string
  album?: string
  album_artist?: string
  track_num?: number
  disc_num?: number
  genre?: string
  release_year?: number
  cover_asset_id?: string
  accent_color?: string
  lyrics_lrc?: string
}

export interface CreateAudioPlaylistRequest {
  name: string
  description?: string
  cover_asset_id?: string
  accent_color?: string
  track_ids?: string[]
}

export interface PatchAudioPlaylistRequest {
  name?: string
  description?: string
  cover_asset_id?: string
  accent_color?: string
}

export const audioQueryKeys = {
  all: ['audio'] as const,
  library: ['audio', 'library'] as const,
  playlists: ['audio', 'playlists'] as const,
}

export const audioLibraryQuery = queryOptions({
  queryKey: audioQueryKeys.library,
  queryFn: ({ signal }) => request<AudioLibraryResponse>('/api/v1/audio/library', { signal }),
  staleTime: 15_000,
})

export function updateAudioTrack(
  assetId: string,
  body: PatchAudioTrackRequest,
): Promise<AudioTrackDTO> {
  return request<AudioTrackDTO>(`/api/v1/audio/tracks/${encodePathSegment(assetId)}`, {
    method: 'PATCH',
    body,
  })
}

export function recordTrackPlay(
  assetId: string,
  body: { position_ms?: number; increment_play?: boolean },
): Promise<AudioTrackDTO> {
  return request<AudioTrackDTO>(`/api/v1/audio/tracks/${encodePathSegment(assetId)}:play`, {
    method: 'POST',
    body,
  })
}

export function createAudioPlaylist(body: CreateAudioPlaylistRequest): Promise<AudioPlaylistDTO> {
  return request<AudioPlaylistDTO>('/api/v1/audio/playlists', {
    method: 'POST',
    body,
  })
}

export function updateAudioPlaylist(
  playlistId: string,
  body: PatchAudioPlaylistRequest,
): Promise<AudioPlaylistDTO> {
  return request<AudioPlaylistDTO>(`/api/v1/audio/playlists/${encodePathSegment(playlistId)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteAudioPlaylist(playlistId: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`/api/v1/audio/playlists/${encodePathSegment(playlistId)}`, {
    method: 'DELETE',
  })
}

export function replacePlaylistItems(
  playlistId: string,
  trackIds: string[],
): Promise<AudioPlaylistDTO> {
  return request<AudioPlaylistDTO>(
    `/api/v1/audio/playlists/${encodePathSegment(playlistId)}/items`,
    {
      method: 'PUT',
      body: { track_ids: trackIds },
    },
  )
}
