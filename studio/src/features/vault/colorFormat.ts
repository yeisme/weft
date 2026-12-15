import { parseHexColor, toHexColor } from '../music/musicTint'

/**
 * Colour value formats for the inspector swatches and the colour spectrum ribbon (#14).
 * The chosen format is persisted in `weft-color-format:v1` and the ribbon's open state in
 * `weft-color-ribbon:v1` (see docs/archive/m18-50-details-blueprint.md §2).
 */
export type ColorFormat = 'hex' | 'rgb' | 'oklch'
export const COLOR_FORMATS: readonly ColorFormat[] = ['hex', 'rgb', 'oklch']

export const COLOR_FORMAT_STORAGE_KEY = 'weft-color-format:v1'
export const COLOR_RIBBON_STORAGE_KEY = 'weft-color-ribbon:v1'

/** Twelve hue buckets at 30° steps: 0°, 30° … 330°. */
export const RIBBON_HUES: readonly number[] = Array.from({ length: 12 }, (_, i) => i * 30)

export interface HueBucket {
  /** Bucket centre in degrees (0–330). */
  hue: number
  /** A real colour extracted from library assets that falls in this bucket. */
  hex: string
}

function readStoredJson<T extends object>(key: string): Partial<T> | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : null
  } catch {
    return null
  }
}

function writeStoredJson(key: string, value: object): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be unavailable (private mode, quota); the in-memory state still applies.
  }
}

export function loadColorFormat(): ColorFormat {
  const stored = readStoredJson<{ v: number; format: ColorFormat }>(COLOR_FORMAT_STORAGE_KEY)
  if (stored?.v === 1 && COLOR_FORMATS.includes(stored.format as ColorFormat)) {
    return stored.format as ColorFormat
  }
  return 'hex'
}

export function saveColorFormat(format: ColorFormat): void {
  writeStoredJson(COLOR_FORMAT_STORAGE_KEY, { v: 1, format })
}

export function loadColorRibbonOpen(): boolean {
  const stored = readStoredJson<{ v: number; open: boolean }>(COLOR_RIBBON_STORAGE_KEY)
  return stored?.v === 1 ? stored.open === true : false
}

export function saveColorRibbonOpen(open: boolean): void {
  writeStoredJson(COLOR_RIBBON_STORAGE_KEY, { v: 1, open })
}

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
}

/** sRGB (0–1 channels) → OKLab, using Björn Ottosson's reference matrices. */
function linearSrgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export function hexToOklch(hex: string | null | undefined): [number, number, number] | null {
  if (!hex) return null
  const rgb = parseHexColor(hex)
  if (!rgb) return null
  const [L, a, b] = linearSrgbToOklab(
    srgbToLinear(rgb[0]),
    srgbToLinear(rgb[1]),
    srgbToLinear(rgb[2]),
  )
  const c = Math.sqrt(a * a + b * b)
  let h = (Math.atan2(b, a) * 180) / Math.PI
  if (h < 0) h += 360
  return [L, c, h]
}

/** Formats a `#rgb` / `#rrggbb` colour as `hex`, `rgb(r g b)` or `oklch(L% C H)`. */
export function formatColor(hex: string, format: ColorFormat): string {
  const trimmed = hex.trim()
  const rgb = parseHexColor(trimmed)
  if (!rgb) return trimmed
  if (format === 'rgb') {
    const [r, g, b] = rgb.map((channel) => Math.round(channel * 255)) as [number, number, number]
    return `rgb(${r} ${g} ${b})`
  }
  if (format === 'oklch') {
    const oklch = hexToOklch(trimmed)
    if (!oklch) return trimmed
    const [L, c, h] = oklch
    return `oklch(${(L * 100).toFixed(1)}% ${c.toFixed(3)} ${Math.round(h)})`
  }
  return toHexColor(rgb).toUpperCase()
}

/** Below this OKLCH chroma a colour reads as grey and belongs to `color:mono`, not to a hue bucket. */
export const ACHROMATIC_CHROMA = 0.04

/**
 * Hue in degrees (0–360) of a colour in OKLCH — the same hue the inspector prints for copied
 * values — or null for non-colours and near-greys.
 */
export function hueOf(hex: string | null | undefined): number | null {
  const oklch = hexToOklch(hex)
  if (!oklch || oklch[1] < ACHROMATIC_CHROMA) return null
  return oklch[2]
}

/**
 * Clusters real extracted colours into the twelve 30° hue buckets. Each bucket is represented by
 * the first real asset colour that lands in it (no hard-coded palette), and empty buckets are
 * skipped. Input order (most-dominant first) is preserved inside a bucket.
 */
export function clusterHueBuckets(colors: readonly (string | undefined)[]): HueBucket[] {
  const byBucket = new Map<number, string>()
  for (const color of colors) {
    const hue = hueOf(color)
    if (hue === null) continue
    const bucket = RIBBON_HUES.reduce((best, step) =>
      Math.abs(step - hue) < Math.abs(best - hue) ? step : best
    )
    const key = bucket === 360 ? 0 : bucket
    if (!byBucket.has(key)) byBucket.set(key, color as string)
  }
  return RIBBON_HUES.filter((hue) => byBucket.has(hue)).map((hue) => ({
    hue,
    hex: byBucket.get(hue) as string,
  }))
}
