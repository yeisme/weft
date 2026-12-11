import { describe, expect, it } from 'vitest'
import {
  ACCENT_LIGHTNESS_RANGE,
  ACCENT_MAX_SATURATION,
  TINT_SOFT_PERCENT,
  TINT_STRONG_PERCENT,
  clampAccent,
  hslToRgb,
  parseHexColor,
  rgbToHsl,
  tonalStyle,
  toHexColor,
  type RGB,
} from './musicTint'

/**
 * Theme tokens mirrored from src/index.css (`--bg-canvas`, `--bg-surface`, `--ink`, `--ink-2`,
 * `--accent`). `--accent` is the CSS fallback used when a track has no usable accent colour.
 */
const THEMES = {
  light: { canvas: '#f8f7f3', surface: '#fffefb', ink: '#161513', ink2: '#57534c', accent: '#161513' },
  dark: { canvas: '#121211', surface: '#1a1a18', ink: '#edece8', ink2: '#aaa8a1', accent: '#edece8' },
  sage: { canvas: '#f5f8f5', surface: '#fcfdfb', ink: '#17211b', ink2: '#4b5d52', accent: '#1f6f5c' },
  sand: { canvas: '#faf7f0', surface: '#fffdf9', ink: '#241e18', ink2: '#5d5144', accent: '#9a5b25' },
  midnight: { canvas: '#0f131a', surface: '#161b24', ink: '#e6eaf2', ink2: '#a7b0c2', accent: '#c3d0f4' },
} as const

const rgb = (hex: string): RGB => {
  const parsed = parseHexColor(hex)
  if (!parsed) throw new Error(`bad fixture colour ${hex}`)
  return parsed
}

function luminance([r, g, b]: RGB): number {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `color-mix(in srgb, accent P%, base)` — linear interpolation of gamma-encoded channels. */
function mix(accent: RGB, base: RGB, percent: number): RGB {
  const p = percent / 100
  return [
    accent[0] * p + base[0] * (1 - p),
    accent[1] * p + base[1] * (1 - p),
    accent[2] * p + base[2] * (1 - p),
  ]
}

/** Every hue × saturation × lightness corner, plus the extremes real metadata produces. */
function accentGrid(): string[] {
  const grid: string[] = ['#000000', '#ffffff', '#ff00ff', '#00ffff', '#ffff00', '#ff0000', '#7f7f7f']
  for (let hue = 0; hue < 24; hue += 1) {
    for (const saturation of [0, 0.35, 0.7, 1]) {
      for (const lightness of [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1]) {
        grid.push(toHexColor(hslToRgb([hue / 24, saturation, lightness])))
      }
    }
  }
  return grid
}

describe('clampAccent', () => {
  it('rejects anything that is not a hex colour so CSS falls back to the theme accent', () => {
    for (const bad of ['', '  ', 'rebeccapurple', 'rgb(1,2,3)', '#12', '#12345', '#gggggg', null, undefined]) {
      expect(clampAccent(bad as string | null | undefined), String(bad)).toBeUndefined()
    }
  })

  it('accepts #rgb, #rrggbb and bare hex', () => {
    expect(clampAccent('#f00')).toBeDefined()
    expect(clampAccent('336699')).toBeDefined()
    expect(clampAccent('  #336699 ')).toBeDefined()
  })

  it('pulls every accent into the calm lightness / saturation band', () => {
    const [minL, maxL] = ACCENT_LIGHTNESS_RANGE
    for (const accent of accentGrid()) {
      const clamped = clampAccent(accent)
      expect(clamped, accent).toMatch(/^#[0-9a-f]{6}$/)
      const [, s, l] = rgbToHsl(rgb(clamped as string))
      // 8-bit rounding can move HSL by a hair, so allow a small epsilon.
      expect(l, `${accent} → ${clamped}`).toBeGreaterThanOrEqual(minL - 0.01)
      expect(l, `${accent} → ${clamped}`).toBeLessThanOrEqual(maxL + 0.01)
      expect(s, `${accent} → ${clamped}`).toBeLessThanOrEqual(ACCENT_MAX_SATURATION + 0.01)
    }
  })

  it('is effectively idempotent', () => {
    for (const accent of accentGrid().slice(0, 80)) {
      const once = clampAccent(accent) as string
      const twice = clampAccent(once) as string
      const delta = rgb(once).map((c, i) => Math.abs(c - rgb(twice)[i]))
      expect(Math.max(...delta), accent).toBeLessThan(0.01)
    }
  })

  it('leaves an already-calm colour essentially untouched', () => {
    const calm = '#4a7c6f'
    const out = rgb(clampAccent(calm) as string)
    const src = rgb(calm)
    expect(Math.max(...out.map((c, i) => Math.abs(c - src[i])))).toBeLessThan(0.01)
  })
})

describe('tonalStyle', () => {
  it('exposes the clamped accent and the tint strengths index.css consumes', () => {
    const style = tonalStyle('#ff00ff') as Record<string, string>
    expect(style['--music-accent']).toMatch(/^#[0-9a-f]{6}$/)
    expect(style['--music-accent']).not.toBe('#ff00ff')
    expect(style['--music-tint-soft']).toBe(`${TINT_SOFT_PERCENT}%`)
    expect(style['--music-tint-strong']).toBe(`${TINT_STRONG_PERCENT}%`)
  })

  it('omits the accent variable for unusable input so var(--accent) takes over', () => {
    const style = tonalStyle('nope') as Record<string, string>
    expect('--music-accent' in style).toBe(false)
    expect(style['--music-tint-soft']).toBe(`${TINT_SOFT_PERCENT}%`)
  })
})

describe('WCAG contrast of tinted surfaces across light / dark / sage / sand', () => {
  const accents = accentGrid()

  for (const [name, theme] of Object.entries(THEMES)) {
    describe(`${name} theme`, () => {
      const candidates = [...accents.map((a) => rgb(clampAccent(a) as string)), rgb(theme.accent)]

      it(`keeps --ink and --ink-2 >= 4.5:1 on a soft (${TINT_SOFT_PERCENT}%) tint of canvas and surface`, () => {
        for (const base of [theme.canvas, theme.surface]) {
          for (const accent of candidates) {
            const bg = mix(accent, rgb(base), TINT_SOFT_PERCENT)
            expect(contrast(rgb(theme.ink), bg)).toBeGreaterThanOrEqual(4.5)
            expect(contrast(rgb(theme.ink2), bg)).toBeGreaterThanOrEqual(4.5)
          }
        }
      })

      it(`keeps --ink >= 4.5:1 on the strong (${TINT_STRONG_PERCENT}%) hero wash`, () => {
        for (const accent of candidates) {
          const bg = mix(accent, rgb(theme.canvas), TINT_STRONG_PERCENT)
          expect(contrast(rgb(theme.ink), bg)).toBeGreaterThanOrEqual(4.5)
        }
      })
    })
  }

  it('is why hero copy must stay on --ink: --ink-2 is NOT guaranteed at the strong tint', () => {
    // Guard rail for the rule documented in musicTint.ts. If token changes ever make this
    // fail, the hero rule can be relaxed deliberately instead of drifting by accident.
    const worstInk2 = Math.min(
      ...Object.values(THEMES).flatMap((theme) =>
        accents.map((a) =>
          contrast(
            rgb(theme.ink2),
            mix(rgb(clampAccent(a) as string), rgb(theme.canvas), TINT_STRONG_PERCENT),
          ),
        ),
      ),
    )
    expect(worstInk2).toBeLessThan(4.5)
  })
})
