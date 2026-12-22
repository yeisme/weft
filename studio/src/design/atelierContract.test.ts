import { studioThemeSource } from '../test/studioThemeSource'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Locks the Tactile Atelier foundation (`src/styles/atelier.css`): every theme supplies the four
 * material inputs, the shadow aliases in `index.css` are built from the derived stacks (never raw
 * rgba), and tactile motion is gated behind the reduced-motion switch. jsdom does not resolve the
 * cascade, so like `tokenContract.test.ts` this reads the source.
 */

const atelier = readFileSync('src/styles/atelier.css', 'utf8') as string
const index = studioThemeSource()

const THEMES = ['light', 'dark', 'sage', 'sand', 'midnight'] as const
const INPUTS = ['--shadow-rgb', '--hi-rgb', '--depth', '--hi-strength'] as const
const ALIASES = ['--specular-top', '--shadow-card', '--shadow-card-hover', '--shadow-stage', '--shadow-float', '--shadow-popover'] as const

const blockFor = (css: string, theme: string): string => {
  const start = css.indexOf(`[data-theme="${theme}"] {`)
  expect(start, `${theme} block`).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('\n}', start))
}

describe('Tactile Atelier foundation', () => {
  it('is imported by index.css before any rule that uses its tokens', () => {
    expect(index.indexOf('@import "./styles/atelier.css";')).toBeGreaterThan(index.indexOf('@import "tailwindcss";'))
    expect(index.indexOf('@import "./styles/atelier.css";')).toBeLessThan(index.indexOf(':root {'))
  })

  it.each(THEMES)('%s supplies the four material inputs', (theme) => {
    const block = blockFor(atelier, theme)
    for (const input of INPUTS) expect(block, `${theme} ${input}`).toContain(`${input}:`)
  })

  it.each(THEMES)('%s builds its shadow aliases from the derived stacks', (theme) => {
    const block = blockFor(index, theme)
    for (const alias of ALIASES) {
      const line = block.split('\n').find((l) => l.trim().startsWith(`${alias}:`))
      expect(line, `${theme} ${alias}`).toBeDefined()
      expect(line, `${theme} ${alias} must reference tokens`).toMatch(/var\(--(edge|lift)-/)
      expect(line, `${theme} ${alias} must not hard-code a colour`).not.toMatch(/rgba?\(/)
    }
  })

  it('derives every stack from the theme inputs rather than literal colours', () => {
    const derived = atelier.slice(atelier.indexOf('--edge-hi:'), atelier.indexOf('--tracking-kicker'))
    expect(derived).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(derived).not.toMatch(/rgba?\(\s*\d/)
    for (const token of ['--edge-hi', '--edge-lo', '--lift-1', '--lift-2', '--lift-3', '--deboss', '--press']) {
      expect(derived, token).toContain(`${token}:`)
    }
  })

  it('keeps the press state transform-free so it never moves a hit area or fights the shell motion', () => {
    for (const [, selector, body] of atelier.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selector.includes('.at-press') && !selector.includes('.at-ink')) continue
      expect(body, selector.trim()).not.toMatch(/\btransform\s*:/)
      expect(body, selector.trim()).not.toMatch(/\btransition\s*:/)
    }
    expect(atelier).toContain('.at-press.at-paper:not(:disabled):active')
  })

  it('animates nothing outside compositor-friendly properties', () => {
    const motion = [...atelier.matchAll(/\b(?:transition|animation)\s*:\s*([^;]+);/g)].map((m) => m[1])
    for (const value of motion) expect(value).not.toMatch(/\b(?:width|height|top|left|shadow|color|all)\b/)
  })

  it('ships the publishing type roles the surfaces build on', () => {
    for (const cls of ['.at-kicker', '.at-display', '.at-section', '.at-title', '.at-standfirst', '.at-numeral', '.at-folio', '.at-caption', '.at-rule']) {
      expect(atelier, cls).toContain(`${cls} {`)
    }
  })

  it('ships the shared materials and keeps every colour in them token-derived', () => {
    for (const cls of ['.at-paper', '.at-sheet', '.at-float', '.at-well', '.at-ink', '.at-press', '.at-stack', '.at-mat']) {
      expect(atelier, cls).toContain(`${cls} {`)
    }
    expect(atelier).toContain('.at-fold::after {')
    const components = atelier.slice(atelier.indexOf('@layer components'))
    expect(components).not.toMatch(/#[0-9a-f]{3,8}\b/i)
  })

  it('keeps bindings, stacked edges and button faces on the shared material tokens', () => {
    expect(atelier).toMatch(/\.at-bound::before\s*\{[^}]*var\(--metal\)[^}]*pointer-events: none/)
    expect(atelier).toMatch(/\.at-stack\s*\{[^}]*var\(--stack-lip\)/)
    for (const token of ['--keycap', '--keycap-ink', '--spine', '--paper-edge', '--paper-face']) {
      expect(atelier, token).toContain(`${token}:`)
    }
    const motion = readFileSync('src/app/studioMotion.css', 'utf8')
    expect(motion).not.toMatch(/animation:\s*weft-reveal|\brotate[XY]\(/)
    expect(index).toMatch(/\[data-flipped="false"\] > \.weft-flip-back,[^}]+visibility:\s*hidden/)
    for (const part of ['card', 'face']) {
      expect(index).toContain(`:not([data-reduced-motion="true"], [data-page-hidden]) .weft-flip-${part} {`)
    }
  })
})
