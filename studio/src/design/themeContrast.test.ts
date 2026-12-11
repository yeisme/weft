// @ts-expect-error Node built-in is available in the Vitest runtime
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { STAGE_COLORS } from './stageColors'
import { PAPER_SWATCHES } from './swatches'

const cssSource = readFileSync('src/index.css', 'utf8') as string

type RGB = [number, number, number] // 0..1
type RGBA = [number, number, number, number] // r,g,b in 0..1, a in 0..1

const THEME_NAMES = ['light', 'dark', 'sage', 'sand', 'midnight'] as const
type ThemeName = (typeof THEME_NAMES)[number]

const DEAD_ALIAS_TOKENS = [
  '--bg-panel',
  '--border-hairline',
  '--border-strong',
  '--text-primary',
  '--text-secondary',
  '--text-muted',
  '--emerald',
  '--emerald-bg',
  '--emerald-border',
  '--amber',
  '--amber-bg',
  '--amber-border',
  '--info',
  '--info-bg',
  '--info-border',
] as const

function extractThemeBlock(css: string, theme: ThemeName): Record<string, string> {
  const selector = `[data-theme="${theme}"]`
  const idx = css.indexOf(selector)
  if (idx === -1) throw new Error(`Missing theme block for ${theme}`)
  const openBrace = css.indexOf('{', idx)
  const closeBrace = css.indexOf('}', openBrace)
  if (openBrace === -1 || closeBrace === -1) throw new Error(`Malformed block for ${theme}`)
  const body = css.slice(openBrace + 1, closeBrace)
  const tokens: Record<string, string> = {}
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(body)) !== null) {
    tokens[match[1]] = match[2].trim()
  }
  return tokens
}

function parseColor(raw: string): RGBA {
  const s = raw.trim()
  if (s.startsWith('#')) {
    const hex = s.slice(1)
    if (hex.length === 6) {
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
        1,
      ]
    }
  }
  const rgbaMatch = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i)
  if (rgbaMatch) {
    return [
      Number(rgbaMatch[1]) / 255,
      Number(rgbaMatch[2]) / 255,
      Number(rgbaMatch[3]) / 255,
      rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1,
    ]
  }
  throw new Error(`Unsupported color value: ${raw}`)
}

function compositeOver(fg: RGBA, bg: RGB): RGB {
  const a = fg[3]
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
  ]
}

function toRGB(raw: string, backdrop?: RGB): RGB {
  const rgba = parseColor(raw)
  if (rgba[3] >= 1) return [rgba[0], rgba[1], rgba[2]]
  if (!backdrop) throw new Error(`Translucent color ${raw} requires a backdrop`)
  return compositeOver(rgba, backdrop)
}

function linearizeChannel(c: number): number {
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance([r, g, b]: RGB): number {
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b)
}

function contrastRatio(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

function srgbToOklab([r, g, b]: RGB): [number, number, number] {
  const lr = linearizeChannel(r)
  const lg = linearizeChannel(g)
  const lb = linearizeChannel(b)

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb

  const l_ = Math.cbrt(l)
  const m_ = Math.cbrt(m)
  const s_ = Math.cbrt(s)

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ]
}

function oklabDistance(a: RGB, b: RGB): number {
  const [L1, a1, b1] = srgbToOklab(a)
  const [L2, a2, b2] = srgbToOklab(b)
  return Math.hypot(L1 - L2, a1 - a2, b1 - b2)
}

const PARSED_THEMES = Object.fromEntries(
  THEME_NAMES.map((name) => [name, extractThemeBlock(cssSource, name)]),
) as Record<ThemeName, Record<string, string>>

describe('M18 5-theme token & WCAG 2.1 contrast gates', () => {
  it('removes all 15 dead compatibility alias tokens from studio/src/index.css', () => {
    for (const dead of DEAD_ALIAS_TOKENS) {
      expect(cssSource, `dead token ${dead} still present`).not.toContain(`${dead}:`)
      for (const name of THEME_NAMES) {
        expect(PARSED_THEMES[name][dead], `${name} still defines ${dead}`).toBeUndefined()
      }
    }
  })

  it('enforces 5-level surface luminance monotonicity for all 5 themes', () => {
    for (const name of THEME_NAMES) {
      const t = PARSED_THEMES[name]
      const shell = luminance(toRGB(t['--bg-shell']))
      const rail = luminance(toRGB(t['--bg-rail']))
      const canvas = luminance(toRGB(t['--bg-canvas']))
      const surface = luminance(toRGB(t['--bg-surface']))
      const elevated = luminance(toRGB(t['--bg-elevated']))

      if (name === 'dark' || name === 'midnight') {
        expect(shell, `${name}: shell < canvas`).toBeLessThan(canvas)
        expect(canvas, `${name}: canvas < rail`).toBeLessThan(rail)
        expect(rail, `${name}: rail < surface`).toBeLessThan(surface)
        expect(surface, `${name}: surface < elevated`).toBeLessThan(elevated)
      } else {
        expect(shell, `${name}: shell < rail`).toBeLessThan(rail)
        expect(rail, `${name}: rail < canvas`).toBeLessThan(canvas)
        expect(canvas, `${name}: canvas < surface`).toBeLessThan(surface)
        expect(surface, `${name}: surface <= elevated`).toBeLessThanOrEqual(elevated)
      }
    }
  })

  it('passes primary/secondary/muted ink and button foreground contrast (>= 4.5:1)', () => {
    for (const name of THEME_NAMES) {
      const t = PARSED_THEMES[name]
      const bgs = ['--bg-canvas', '--bg-surface', '--bg-elevated'] as const
      for (const inkKey of ['--ink', '--ink-2', '--ink-3'] as const) {
        const ink = toRGB(t[inkKey])
        for (const bgKey of bgs) {
          const bg = toRGB(t[bgKey])
          expect(contrastRatio(ink, bg), `${name} ${inkKey} on ${bgKey}`).toBeGreaterThanOrEqual(4.5)
        }
      }
      expect(
        contrastRatio(toRGB(t['--accent-fg']), toRGB(t['--accent'])),
        `${name} --accent-fg on --accent`,
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(toRGB(t['--signal-fg']), toRGB(t['--signal'])),
        `${name} --signal-fg on --signal`,
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('passes semantic text, pill, focus-ring, control border, chart, and syntax contrast', () => {
    for (const name of THEME_NAMES) {
      const t = PARSED_THEMES[name]
      const surfaces = ['--bg-canvas', '--bg-surface', '--bg-elevated'] as const

      for (const sem of ['--signal', '--star', '--ok', '--danger'] as const) {
        const fg = toRGB(t[sem])
        for (const bgKey of surfaces) {
          const bg = toRGB(t[bgKey])
          expect(contrastRatio(fg, bg), `${name} ${sem} on ${bgKey}`).toBeGreaterThanOrEqual(4.5)
          if (bgKey !== '--bg-canvas') {
            const pillBg = toRGB(t[`${sem}-bg`], bg)
            expect(
              contrastRatio(fg, pillBg),
              `${name} ${sem} on ${sem}-bg over ${bgKey}`,
            ).toBeGreaterThanOrEqual(4.5)
          }
        }
      }

      for (const uiToken of ['--focus-ring', '--line-control'] as const) {
        const fg = toRGB(t[uiToken])
        for (const bgKey of surfaces) {
          expect(contrastRatio(fg, toRGB(t[bgKey])), `${name} ${uiToken} on ${bgKey}`).toBeGreaterThanOrEqual(3.0)
        }
      }

      for (let i = 1; i <= 5; i += 1) {
        const c = toRGB(t[`--chart-${i}`])
        for (const bgKey of surfaces) {
          expect(contrastRatio(c, toRGB(t[bgKey])), `${name} --chart-${i} on ${bgKey}`).toBeGreaterThanOrEqual(3.0)
        }
      }

      for (const syn of ['--syn-keyword', '--syn-string', '--syn-number', '--syn-comment', '--syn-fn'] as const) {
        const fg = toRGB(t[syn])
        for (const bgKey of ['--bg-surface', '--bg-rail'] as const) {
          expect(contrastRatio(fg, toRGB(t[bgKey])), `${name} ${syn} on ${bgKey}`).toBeGreaterThanOrEqual(4.5)
        }
      }

      const codeStage = toRGB(t['--code-stage'])
      expect(contrastRatio(toRGB(t['--code-ink']), codeStage), `${name} --code-ink on --code-stage`).toBeGreaterThanOrEqual(7.0)
      for (const syn of [
        '--code-syn-keyword',
        '--code-syn-string',
        '--code-syn-number',
        '--code-syn-comment',
        '--code-syn-fn',
      ] as const) {
        expect(contrastRatio(toRGB(t[syn]), codeStage), `${name} ${syn} on --code-stage`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('passes worst-case glass-strong and paper-grain ink contrast', () => {
    const black: RGB = [0, 0, 0]
    const white: RGB = [1, 1, 1]

    for (const name of THEME_NAMES) {
      const t = PARSED_THEMES[name]
      const canvas = toRGB(t['--bg-canvas'])
      const grainAlpha = Number(t['--grain-opacity'])
      expect(grainAlpha).toBeGreaterThan(0)

      for (const inkKey of ['--ink', '--ink-2', '--ink-3'] as const) {
        const ink = toRGB(t[inkKey])
        for (const under of [canvas, black, white]) {
          const glassBg = toRGB(t['--bg-glass-strong'], under)
          expect(
            contrastRatio(ink, glassBg),
            `${name} ${inkKey} on --bg-glass-strong`,
          ).toBeGreaterThanOrEqual(4.5)
        }

        for (const bgKey of ['--bg-canvas', '--bg-surface', '--bg-elevated'] as const) {
          const base = toRGB(t[bgKey])
          const worstGrain = compositeOver([0, 0, 0, grainAlpha], base)
          const worstGrainLight = compositeOver([1, 1, 1, grainAlpha], base)
          expect(
            Math.min(contrastRatio(ink, worstGrain), contrastRatio(ink, worstGrainLight)),
            `${name} ${inkKey} on ${bgKey} + grain`,
          ).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })

  it('maintains pairwise OKLab separation >= 0.08 for chart and semantic palettes', () => {
    for (const name of THEME_NAMES) {
      const t = PARSED_THEMES[name]
      const charts = [1, 2, 3, 4, 5].map((i) => toRGB(t[`--chart-${i}`]))
      for (let i = 0; i < charts.length; i += 1) {
        for (let j = i + 1; j < charts.length; j += 1) {
          expect(
            oklabDistance(charts[i], charts[j]),
            `${name} chart-${i + 1} vs chart-${j + 1}`,
          ).toBeGreaterThanOrEqual(0.08)
        }
      }

      const semantics = ['--signal', '--ok', '--star', '--danger'].map((k) => toRGB(t[k]))
      for (let i = 0; i < semantics.length; i += 1) {
        for (let j = i + 1; j < semantics.length; j += 1) {
          expect(
            oklabDistance(semantics[i], semantics[j]),
            `${name} semantic ${i} vs ${j}`,
          ).toBeGreaterThanOrEqual(0.08)
        }
      }
    }
  })

  it('ensures all 12 paper swatches and hex stage colors clear >= 3.0 across all 15 surfaces', () => {
    for (const name of THEME_NAMES) {
      const t = PARSED_THEMES[name]
      for (const bgKey of ['--bg-canvas', '--bg-surface', '--bg-elevated'] as const) {
        const bg = toRGB(t[bgKey])
        for (const swatch of PAPER_SWATCHES) {
          expect(
            contrastRatio(toRGB(swatch.hex), bg),
            `${name} swatch ${swatch.id} on ${bgKey}`,
          ).toBeGreaterThanOrEqual(3.0)
        }
        for (const [stage, value] of Object.entries(STAGE_COLORS)) {
          if (!value.startsWith('#')) continue
          expect(
            contrastRatio(toRGB(value), bg),
            `${name} stage ${stage} on ${bgKey}`,
          ).toBeGreaterThanOrEqual(3.0)
        }
      }
    }
  })
})
