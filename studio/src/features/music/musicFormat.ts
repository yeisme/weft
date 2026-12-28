/** `m:ss` (or `h:mm:ss` from one hour up). Tolerates NaN / negative / Infinity. */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`
}

export function formatTrackLength(durationMs: number): string {
  return formatClock(durationMs / 1000)
}

/** Whole minutes, never below 1 for non-empty content. */
export function wholeMinutes(durationMs: number): number {
  return durationMs <= 0 ? 0 : Math.max(1, Math.round(durationMs / 60_000))
}

/** `[mm:ss.xx]` — the LRC timestamp for a playback position. */
export function formatLrcTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  const minutes = Math.floor(safe / 60)
  const rest = safe - minutes * 60
  const secs = Math.floor(rest)
  const centis = Math.min(99, Math.floor((rest - secs) * 100))
  return `[${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`
}

/** "24-bit / 96 kHz" for Hi-Res tooltips; empty when the source has no spec. */
export function formatAudioSpec(spec: { bit_depth: number; sample_rate: number }): string {
  const parts: string[] = []
  if (spec.bit_depth > 0) parts.push(`${spec.bit_depth}-bit`)
  if (spec.sample_rate > 0) {
    const khz = spec.sample_rate / 1000
    parts.push(`${Number.isInteger(khz) ? khz : khz.toFixed(1)} kHz`)
  }
  return parts.join(' / ')
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/** The same cover, large enough to fill a sheet. The server makes both sizes together and names the small one. */
export const largeCover = (url: string | undefined): string | undefined => url?.replace('variant=thumb256', 'variant=preview1024').replace('/thumb256?', '/preview1024?')
