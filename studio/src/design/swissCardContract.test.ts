import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Every card shares one frame. Document folds, binding and keycaps are opt-in details inside it.
 * Like `tokenContract.test.ts` this reads the source because jsdom does not resolve the cascade.
 */

const atelier = readFileSync('src/styles/atelier.css', 'utf8') as string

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

describe('Swiss card contract', () => {
  it('defines the card once: one surface, one hairline, one radius, one resting shadow', () => {
    const card = ruleFor(atelier, '.at-card')
    expect(card).toContain('background-color: var(--bg-surface)')
    expect(card).toContain('border: 1px solid var(--line)')
    expect(card).toContain('border-radius: var(--radius-card)')
    expect(card).toContain('box-shadow: var(--shadow-card)')
    expect(atelier).toMatch(/\.at-card-link:not\(:disabled\):hover\s*\{[^}]*box-shadow: var\(--shadow-card-hover\)/)
  })

  it('reserves the shared fold for document fronts and Playbook cards, leaving all other controls clear', () => {
    const fold = ruleFor(atelier, '.at-fold::after')
    expect(fold).toContain('bottom: 0')
    expect(fold).toContain('right: 0')
    expect(fold).toContain('pointer-events: none')
    expect(fold).toContain('var(--paper-edge)')
    expect(fold).not.toContain('display: none')
    const folded = components.filter(file => /\bat-fold\b/.test(readFileSync(file, 'utf8')))
    expect(folded.sort()).toEqual([
      'src/features/playbook/PatternCardList.tsx',
      'src/features/playbook/PromptRecipeList.tsx',
      'src/features/vault/AssetCardPreview.tsx',
      'src/features/vault/BookmarkCard.tsx',
      'src/features/vault/CodeStageCard.tsx',
      'src/features/vault/PaperNoteCard.tsx',
    ])
  })

  it('separates a group with one continuous hairline', () => {
    const rule = ruleFor(atelier, '.at-rule')
    expect(rule).toContain('height: 1px')
    expect(rule).toContain('background: var(--line)')
    expect(rulesOf(atelier).some(([s]) => s.includes('.at-rule::'))).toBe(false)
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

  it('never frames a card twice on one element: `.at-card` brings its own surface, line, radius and shadow', () => {
    const literals = /(["'`])((?:(?!\1)[^\\\n]|\\.)*\bat-card\b(?:(?!\1)[^\\\n]|\\.)*)\1/g
    for (const file of components) {
      for (const [, , cls] of (readFileSync(file, 'utf8') as string).matchAll(literals)) {
        const own = cls.split(/\s+/)
        for (const extra of ['border', 'shadow-[var(--shadow-card)]', 'bg-[var(--bg-surface)]', 'weft-stage', 'at-paper', 'at-sheet']) {
          expect(own, `${file}: "${cls.slice(0, 120)}" repeats ${extra}`).not.toContain(extra)
        }
      }
    }
  })

  it('keeps floating things on one sheet and empty states free of a second frame', () => {
    expect(atelier).toMatch(/:is\(\.at-card, \.weft-popover, \.weft-glass-float\) \.at-empty\s*\{[^}]*border-color: transparent/)
    expect(readFileSync('src/components/ui/EmptyState.tsx', 'utf8')).toContain('at-card at-empty')
  })

  it('names the composer chips one by one, so the island wrapper can never turn into a bar again', () => {
    const composer = readFileSync('src/features/ai/composer.css', 'utf8') as string
    expect(composer).not.toContain('[data-testid^="floating-entity-"]')
    const island = rulesOf(composer).find(([s]) => s.includes('[data-testid="floating-entity-island"]'))?.[1] ?? ''
    expect(island).toContain('background: transparent')
    expect(island).toContain('box-shadow: none')
  })

  it('leaves the search field to its wrapper: a bare input inside one ring', () => {
    const page = readFileSync('src/features/search/SearchPage.tsx', 'utf8') as string
    const input = page.slice(page.indexOf('data-testid="search-page-input"'))
    expect(input.slice(0, input.indexOf('/>'))).toContain('weft-bare-input')
    expect(readFileSync('src/features/search/searchCraft.css', 'utf8')).toContain('.l8-search-input:focus-within')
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
