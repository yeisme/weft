import type { M18SpacesT } from '../../i18n/m18SpacesCopy'

/** Human-readable byte size for the vault KPI card. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

/** Currency formatting from integer cents (no locale noise, matches studio style). */
export function formatRevenue(cents: number, currency = 'USD'): string {
  const val = (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)
  return currency === 'CNY' ? `¥${val}` : `$${val}`
}

export interface HeatmapDay {
  date: string
  count: number
  iso: string
}

function toIso(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Exactly the last 30 calendar days ending today (local midnight boundaries).
 * Missing calendar days are filled with count 0; only real `daily_velocity`
 * entries contribute counts — no synthetic data.
 */
export function buildHeatmapDays(
  dailyVelocity: Array<{ date: string; count: number }>,
  today: Date = new Date(),
): HeatmapDay[] {
  const byIso = new Map<string, number>()
  for (const entry of dailyVelocity) {
    const dayPart = entry.date.slice(0, 10)
    const parsed = new Date(`${dayPart}T00:00:00`)
    if (Number.isNaN(parsed.getTime())) continue
    byIso.set(dayPart, (byIso.get(dayPart) ?? 0) + entry.count)
  }
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const days: HeatmapDay[] = []
  for (let offset = 29; offset >= 0; offset -= 1) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - offset)
    const iso = toIso(d)
    days.push({ date: iso, iso, count: byIso.get(iso) ?? 0 })
  }
  return days
}

/** 0 for empty days, otherwise 1..4 by quartiles of the observed max. */
export function heatmapLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0
  if (max <= 0) return 1
  const ratio = count / max
  if (ratio <= 0.25) return 1
  if (ratio <= 0.5) return 2
  if (ratio <= 0.75) return 3
  return 4
}

/** Single-hue ramp percentages mixed with `--bg-canvas`, indexed by level. */
export const HEATMAP_MIX = [0, 18, 36, 58, 82] as const

/** Localized day label + localized aria text for one heatmap cell. */
export function formatDayAria(
  locale: string,
  iso: string,
  count: number,
  spt: M18SpacesT,
): string {
  const parsed = new Date(`${iso}T00:00:00`)
  const date = new Intl.DateTimeFormat(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
    month: 'long',
    day: 'numeric',
  }).format(parsed)
  return count > 0
    ? spt('heatmapCellAria', { date, count })
    : spt('heatmapCellEmptyAria', { date })
}

/** SVG `polyline` points string for a KPI sparkline; all-zero draws a flat line. */
export function sparkPath(values: number[], w = 84, h = 24): string {
  if (values.length === 0) return `0,${h} ${w},${h}`
  const ratio = values.length > 1 ? w / (values.length - 1) : 0
  const max = Math.max(...values, 0)
  const min = Math.min(...values, 0)
  const span = max - min
  if (span <= 0) {
    const y = h - 1
    return values.map((_, i) => `${(i * ratio).toFixed(2)},${y.toFixed(2)}`).join(' ')
  }
  return values
    .map((raw, i) => {
      const x = i * ratio
      const y = h - 1 - ((raw - min) / span) * (h - 2)
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')
}
