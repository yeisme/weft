import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Nothing on a page stands in a box: entries are parted by hairlines, and a picture has no frame.
 * Like `tokenContract.test.ts` this reads the source because jsdom does not resolve the cascade.
 */

function walk(dir: string, ext: RegExp): string[] {
  return (readdirSync(dir) as string[]).flatMap((entry) => {
    const full = join(dir, entry)
    return statSync(full).isDirectory() ? walk(full, ext) : ext.test(full) ? [full] : []
  })
}

/** The markdown engine owns its own block styles; `viewer/` is a standalone page outside the shell. */
const OUTSIDE = /^src\/(components\/markdown|viewer)\//
const files = (ext: RegExp) =>
  walk('src', ext)
    .map((f) => relative('.', f))
    .filter((f) => !OUTSIDE.test(f) && !/\.test\.tsx?$/.test(f))
const styles = files(/\.css$/)
const components = files(/\.tsx$/)

/** `selector { body }` pairs, comments removed. */
const rulesOf = (css: string): [string, string][] =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]])
const ruleFor = (css: string, selector: string): string =>
  rulesOf(css).find(([s]) => s === selector)?.[1] ?? ''

describe('No cards', () => {
  it('has no class for a card, so nothing gets a frame by asking for one', () => {
    // index.css still names the old card in one rule that finds nothing; whoever next opens that file may take it out.
    for (const file of [...styles.filter((f) => f !== 'src/index.css'), ...components]) expect(readFileSync(file, 'utf8'), file).not.toMatch(/\bat-card\b/)
  })

  it('gives a picture no frame: the picture is the tile', () => {
    const wall = readFileSync('src/features/vault/objects/objects.css', 'utf8') as string
    expect(ruleFor(wall, '.obj-face')).not.toMatch(/border:|box-shadow:|padding:/)
    expect(ruleFor(wall, '.obj-picture')).not.toMatch(/border:|box-shadow:|padding:/)
  })

  it('draws no coloured stripe down the side of a card', () => {
    // A stripe is a 1-6px wide, colour-filled pseudo-element pinned to an edge.
    for (const file of styles) {
      for (const [selector, body] of rulesOf(readFileSync(file, 'utf8') as string)) {
        if (!/::(?:before|after)/.test(selector) || !/position:\s*absolute/.test(body)) continue
        const stripe = /\bwidth:\s*[1-6]px/.test(body) && /background[^;]*var\(--(?:signal|ok|star|danger|accent)\)/.test(body) && !/\bheight:/.test(body)
        expect(stripe, `${file}: ${selector}`).toBe(false)
      }
    }
    for (const file of components) {
      const source = readFileSync(file, 'utf8') as string
      expect(source, file).not.toMatch(/\bbefore:w-\[?[1-6](?:px)?\]?/)
      expect(source, file).not.toMatch(/\bborder-l-(?:\[[2-9]px\]|[2-8])\b/)
    }
    expect(styles.some((f) => /weft-audio-sleeve::/.test(readFileSync(f, 'utf8') as string))).toBe(false)
  })

  it('keeps floating things on one sheet and empty states free of a second frame', () => {
    expect(readFileSync('src/components/ui/EmptyState.tsx', 'utf8')).not.toMatch(/at-card|\bborder\b|shadow/)
  })

  it('holds everything about the Agent on one sheet, so nothing hangs over the page by itself', () => {
    const layer = readFileSync('src/features/ai/layer/agentLayer.css', 'utf8') as string
    const floating = rulesOf(layer).filter(([, body]) => /box-shadow:[^;]*var\(--(?:shadow-)?float\)/.test(body)).map(([selector]) => selector)
    expect(floating).toEqual(['.agent-sheet'])
    expect(ruleFor(layer, '.agent-layer')).toContain('z-index: var(--z-agent-layer)')
  })

  it('leaves the search field to its wrapper: a bare input inside one ring, and the same one on every page', () => {
    const field = readFileSync('src/components/page/PageSearchField.tsx', 'utf8') as string
    expect(field).toMatch(/className="weft-search"[\s\S]*className="weft-bare-input"/)
    expect(readFileSync('src/features/search/SearchPage.tsx', 'utf8')).not.toMatch(/<input\b/)
  })

  it('wins the cascade by layer, not by force', () => {
    for (const file of styles.filter((f) => f !== 'src/index.css')) {
      const declarations = rulesOf(readFileSync(file, 'utf8') as string).map(([, body]) => body).join('\n')
      expect(declarations, file).not.toContain('!important')
    }
  })

  it('does not mix named and pixel container steps on one property (Tailwind sorts them out of order)', () => {
    const named = /@(?:xs|sm|md|lg|xl|\d?xl):grid-cols-/
    const pixel = /@min-\[\d+px\]:grid-cols-/
    for (const file of components) {
      for (const [, cls] of (readFileSync(file, 'utf8') as string).matchAll(/className=(?:"|\{`)([^"`]*)/g)) {
        expect(named.test(cls) && pixel.test(cls), `${file}: ${cls.slice(0, 140)}`).toBe(false)
      }
    }
  })
})
