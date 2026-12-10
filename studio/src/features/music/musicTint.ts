import type { CSSProperties } from 'react'

/**
 * Tonal theming for music surfaces.
 *
 * An album's `accent_color` comes from file metadata, so it can be anything: pure black,
 * pure white, neon. We never paint it directly. Instead we:
 *   1. clamp it into a calm lightness / saturation band (no neon, no near-black/white), then
 *   2. let CSS dilute it into the active theme surface with `color-mix(in srgb, …)`.
 *
 * The strengths below are what index.css reads through `--music-tint-soft` / `--music-tint-strong`.
 * `musicTint.test.ts` proves the WCAG contrast promises for all four themes:
 *   - soft (page / sheet / mini-player backdrops): `--ink` AND `--ink-2` stay >= 4.5:1
 *   - strong (hero wash): only `--ink` is guaranteed, so hero copy must not use `--ink-2` / `--ink-3`
 * `--ink-3` is never safe on a tint; keep it for plain canvas / surface.
 */
export const TINT_SOFT_PERCENT = 12
export const TINT_STRONG_PERCENT = 28
export const ACCENT_LIGHTNESS_RANGE = [0.3, 0.62] as const
export const ACCENT_MAX_SATURATION = 0.7

export type RGB = readonly [r: number, g: number, b: number]
type HSL = readonly [h: number, s: number, l: number]

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

/** Parses `#rgb` / `#rrggbb` (the `#` is optional) into 0..1 channels; anything else is null. */
export function parseHexColor(input: string | null | undefined): RGB | null {
  const match = input ? HEX_RE.exec(input.trim()) : null
  if (!match) return null
  const digits =
    match[1].length === 3
      ? match[1]
          .split('')
          .map((c) => c + c)
          .join('')
      : match[1]
  return [
    parseInt(digits.slice(0, 2), 16) / 255,
    parseInt(digits.slice(2, 4), 16) / 255,
    parseInt(digits.slice(4, 6), 16) / 255,
  ]
}

export function toHexColor([r, g, b]: RGB): string {
  const byte = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${byte(r)}${byte(g)}${byte(b)}`
}

export function rgbToHsl([r, g, b]: RGB): HSL {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [h / 6, s, l]
}

export function hslToRgb([h, s, l]: HSL): RGB {
  const a = s * Math.min(l, 1 - l)
  const channel = (n: number) => {
    const k = (n + h * 12) % 12
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [channel(0), channel(8), channel(4)]
}

/**
 * Returns a safe `#rrggbb` accent, or `undefined` when the input is not a hex colour.
 * Callers omit the CSS variable in that case so the theme's own `--accent` takes over.
 */
export function clampAccent(input: string | null | undefined): string | undefined {
  const rgb = parseHexColor(input)
  if (!rgb) return undefined
  const [h, s, l] = rgbToHsl(rgb)
  const [minL, maxL] = ACCENT_LIGHTNESS_RANGE
  return toHexColor(
    hslToRgb([h, Math.min(s, ACCENT_MAX_SATURATION), Math.min(maxL, Math.max(minL, l))]),
  )
}

/** Inline custom properties consumed by the `.music-tonal-*` utilities in index.css. */
export function tonalStyle(accent: string | null | undefined): CSSProperties {
  const clamped = clampAccent(accent)
  return {
    ...(clamped ? { '--music-accent': clamped } : {}),
    '--music-tint-soft': `${TINT_SOFT_PERCENT}%`,
    '--music-tint-strong': `${TINT_STRONG_PERCENT}%`,
  } as CSSProperties
}
