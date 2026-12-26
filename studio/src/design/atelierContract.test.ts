import { studioThemeSource } from '../test/studioThemeSource'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Locks the foundation of Gallery white (`src/styles/atelier.css`): the pictures are the material, so everything under them
 * is flat. One shadow exists, for what really floats, and a theme only decides its colour. jsdom does not resolve the
 * cascade, so like `tokenContract.test.ts` this reads the source.
 */

const atelier = readFileSync('src/styles/atelier.css', 'utf8') as string
const index = studioThemeSource()
const rules = atelier.replace(/\/\*[\s\S]*?\*\//g, '')

const THEMES = ['light', 'dark', 'sage', 'sand', 'midnight'] as const

const blockFor = (css: string, theme: string): string => {
  const start = css.indexOf(`[data-theme="${theme}"] {`)
  expect(start, `${theme} block`).toBeGreaterThanOrEqual(0)
  return css.slice(start, css.indexOf('}', start))
}
const valueOf = (css: string, token: string) => new RegExp(`(?:^|[\\s{;])${token}:\\s*([^;]+);`).exec(css)?.[1].trim()

describe('Gallery white foundation', () => {
  it('is imported by index.css before any rule that uses its tokens', () => {
    expect(index.indexOf('@import "./styles/atelier.css";')).toBeGreaterThan(index.indexOf('@import "tailwindcss";'))
    expect(index.indexOf('@import "./styles/atelier.css";')).toBeLessThan(index.indexOf(':root {'))
  })

  it.each(THEMES)('%s lies flat, and only gives a shadow to what floats', (theme) => {
    const block = blockFor(index, theme)
    for (const flat of ['--specular-top', '--shadow-card', '--shadow-card-hover', '--shadow-stage']) expect(valueOf(block, flat), `${theme} ${flat}`).toBe('var(--flat)')
    for (const float of ['--shadow-float', '--shadow-popover']) expect(valueOf(block, float), `${theme} ${float}`).toBe('var(--float)')
  })

  it.each(THEMES)('%s decides the colour of the shadow and nothing else about it', (theme) => {
    const block = blockFor(atelier, theme)
    for (const input of ['--shadow-rgb', '--depth']) expect(valueOf(block, input), `${theme} ${input}`).toBeDefined()
    expect(valueOf(block, '--float')).toBeUndefined()
    expect(valueOf(rules, '--float')).toMatch(/rgb\(var\(--shadow-rgb\)/)
  })

  it('draws no paper: the names of the materials before are empty', () => {
    for (const name of ['--edge-hi', '--edge-lo', '--lift-1', '--lift-2', '--stack-lip', '--deboss', '--press', '--keycap', '--keycap-ink']) {
      expect(valueOf(rules, name), name).toBe('var(--flat)')
    }
    for (const name of ['--paper-face', '--key-face', '--grain-url', '--spine']) expect(valueOf(rules, name), name).toBe('none')
    for (const thing of ['.at-fold', '.at-bound', '.at-stack', '.at-mat']) expect(rules, thing).not.toContain(thing)
  })

  it('answers a press with colour, so it never moves a hit area or fights the shell motion', () => {
    for (const [, selector, body] of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selector.includes('.at-press') && !selector.includes('.at-ink')) continue
      expect(body, selector.trim()).not.toMatch(/\btransform\s*:/)
      expect(body, selector.trim()).not.toMatch(/\btransition\s*:/)
    }
    expect(atelier).toContain('.at-press.at-paper:not(:disabled):active')
  })

  it('animates nothing outside compositor-friendly properties', () => {
    const motion = [...rules.matchAll(/\b(?:transition|animation)\s*:\s*([^;]+);/g)].map((m) => m[1])
    for (const value of motion) expect(value).not.toMatch(/\b(?:width|height|top|left|shadow|color|all)\b/)
  })

  it('ships the type roles and the few surfaces and controls the pages build on', () => {
    for (const cls of ['.at-kicker', '.at-display', '.at-section', '.at-title', '.at-standfirst', '.at-numeral', '.at-folio', '.at-caption', '.at-rule']) {
      expect(atelier, cls).toContain(`${cls} {`)
    }
    for (const cls of ['.at-card', '.at-tray', '.at-well', '.at-float', '.at-ink', '.at-key', '.weft-search', '.weft-chip', '.weft-tool', '.weft-icon-btn', '.weft-seg', '.weft-select', '.weft-menu-row']) {
      expect(atelier, cls).toContain(`${cls} {`)
    }
  })

  it('takes every colour of a surface or control from the theme', () => {
    const components = rules.slice(rules.indexOf('@layer components'))
    expect(components).not.toMatch(/#[0-9a-f]{3,8}\b/i)
  })

  it('outlines a search field once, around the whole of it', () => {
    expect(valueOf(/\.weft-search > input \{([^}]*)\}/.exec(rules)![1], 'box-shadow')).toBe('none')
    expect(/\.weft-search:focus-within \{([^}]*)\}/.exec(rules)![1]).toContain('outline: 2px solid var(--focus-ring)')
  })

  it('turns a card over and never tilts it', () => {
    expect(readFileSync('src/app/studioMotion.css', 'utf8')).not.toMatch(/animation:\s*weft-reveal|\brotate[XY]\(/)
    expect(index).toMatch(/\[data-flipped="false"\] > \.weft-flip-back,[^}]+visibility:\s*hidden/)
    for (const part of ['card', 'face']) {
      expect(index).toContain(`:not([data-reduced-motion="true"], [data-page-hidden]) .weft-flip-${part} {`)
    }
  })
})
