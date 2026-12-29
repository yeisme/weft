import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { clamp01 } from './musicFormat'

/** Bars shown on a regular / hero library card when real peaks are available. */
export const PEAK_BARS = 48
/** Compact (`sm`) cards stay readable with fewer, wider bars. */
export const COMPACT_PEAK_BARS = 24

/**
 * Resamples backend waveform peaks to `count` bars (max of each bucket, so transients survive) and
 * normalises them to the loudest peak. Returns null when there is nothing usable, so callers can
 * fall back to a decorative waveform instead of drawing a flat line.
 */
export function resamplePeaks(
  peaks: readonly number[] | null | undefined,
  count: number,
): number[] | null {
  const clean = (peaks ?? []).filter(Number.isFinite).map(Math.abs)
  if (clean.length === 0 || count <= 0) return null
  const loudest = Math.max(...clean)
  if (loudest <= 0) return null
  return Array.from({ length: count }, (_, bar) => {
    const from = Math.floor((bar * clean.length) / count)
    const to = Math.max(from + 1, Math.floor(((bar + 1) * clean.length) / count))
    let peak = 0
    for (let i = from; i < to && i < clean.length; i += 1) peak = Math.max(peak, clean[i])
    return Math.max(0.1, clamp01(peak / loudest))
  })
}

/** Deterministic, seed-stable decorative waveform for assets that have no analysed peaks yet. */
export function deterministicPeaks(seed: string, count: number): number[] {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Array.from({ length: count }, (_, idx) => {
    const wave = Math.sin(idx * 0.44 + (hash & 7)) * 0.28 + 0.52
    const jitter = ((Math.imul(hash + idx * 37, 2654435761) >>> 24) / 255) * 0.34
    return Math.max(0.18, Math.min(0.95, wave * 0.65 + jitter))
  })
}

/**
 * Minimal playable track for a vault asset the audio library has not catalogued (yet). Lets the
 * library card start playback in the global player even when `/api/v1/audio/library` is unavailable.
 */
export function trackFromAsset(asset: Pick<AssetDTO, 'id' | 'title' | 'rating' | 'updated_at' | 'blob'>): AudioTrackDTO {
  return {
    asset_id: asset.id,
    title: asset.title || asset.id,
    artist: '',
    album: '',
    album_artist: '',
    track_num: 0,
    disc_num: 0,
    genre: '',
    release_year: 0,
    codec: '',
    sample_rate: 0,
    bit_depth: 0,
    bitrate_kbps: 0,
    channels: 0,
    is_hires: false,
    duration_ms: asset.blob?.duration_ms ?? 0,
    audio_url: resolveAssetMediaUrl(asset.id, 'original'),
    accent_color: asset.blob?.palette?.[0] ?? '',
    waveform_peaks: [],
    lyrics_lrc: '',
    play_count: 0,
    last_position_ms: 0,
    rating: asset.rating,
    tags: [],
    updated_at: asset.updated_at,
  }
}
