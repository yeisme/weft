import { studioThemeSource } from '../test/studioThemeSource'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = studioThemeSource()

function walkFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir) as string[]) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walkFiles(full))
    else out.push(full)
  }
  return out
}

const REQUIRED_DURATIONS = ['--dur-micro', '--dur-popover', '--dur-drawer', '--dur-sheet'] as const
const REQUIRED_REDUCED_SELECTORS = [
  '[data-reduced-motion="true"] *',
  '[data-reduced-motion="true"] .weft-card-interactive:hover',
  '[data-reduced-motion="true"] .weft-skeleton',
  '[data-reduced-motion="true"] .weft-cover-frame',
  '[data-reduced-motion="true"] .weft-cover-layer',
  '[data-reduced-motion="true"] .weft-sticky-title',
  '[data-reduced-motion="true"] .weft-header-swap',
  '[data-reduced-motion="true"] .weft-popover-enter',
] as const

describe('motion policy contract', () => {
  it('defines the four shared motion durations and easing tokens', () => {
    for (const token of REQUIRED_DURATIONS) {
      expect(css, `missing ${token}`).toMatch(new RegExp(`${token}\\s*:`))
    }
    expect(css).toMatch(/--ease-spring\s*:/)
    expect(css).toMatch(/--ease-sheet\s*:/)
  })

  it('provides a reduced-motion fallback for shared motion surfaces', () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/)
    for (const selector of REQUIRED_REDUCED_SELECTORS) {
      expect(css, `missing reduced-motion selector ${selector}`).toContain(selector)
    }
  })

  it('keeps shared transitions on compositor-friendly properties and the 4-tier duration scale', () => {
    const sharedCardRule = css.match(/\.weft-card-interactive\s*\{([\s\S]*?)\}/)?.[1] ?? ''
    expect(sharedCardRule).toContain('transform')
    expect(sharedCardRule).toContain('box-shadow: var(--shadow-card)')
    expect(sharedCardRule).not.toMatch(/transition:[^;]*(?:shadow|color)/)
    expect(sharedCardRule).not.toMatch(/(?:top|left|width|height)\s*:/)
    // Every shared surface reads its duration from a tier token, never a raw millisecond literal.
    expect(sharedCardRule).toMatch(/transition:[\s\S]*var\(--dur-popover\)/)
    expect(sharedCardRule).not.toMatch(/\b\d+ms\b/)

    const sheetRule = css.match(/\.music-sheet-enter\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(sheetRule).toContain('var(--dur-sheet)')
    expect(sheetRule).toContain('var(--ease-sheet)')
    expect(sheetRule).not.toMatch(/\b\d+ms\b/)
  })

  it('keeps the shell and rail motion on the shared curve and compositor properties', () => {
    expect(css).toContain('--ease-spring: cubic-bezier(0.16, 1, 0.3, 1)')
    for (const file of ['src/app/studioMotion.css', 'src/app/railMotion.css']) {
      const source = readFileSync(file, 'utf8')
      expect(source).toContain('prefers-reduced-motion: no-preference')
      expect(source).toContain('data-reduced-motion="true"')
      for (const [, value] of source.matchAll(/(?:transition|animation):\s*([^;]+);/g)) {
        expect(value).toContain('var(--ease-spring)')
        expect(value).not.toMatch(/\b(?:ease|linear|all|width|height|left|top|border|color|shadow)\b(?!-spring)/)
      }
      for (const [, value] of source.matchAll(/transition:\s*([^;]+);/g)) {
        for (const part of value.split(',')) expect(part.trim()).toMatch(/^(?:transform|opacity|filter)\s/)
      }
    }
  })

  it('rejects blanket transitions and geometry interpolation in Studio components', () => {
    const violations = walkFiles('src').filter((file) => {
      if (!file.endsWith('.tsx') || file.endsWith('.test.tsx')) return false
      return /\btransition-(?:all\b|\[[^\]]*\b(?:width|height|top|left)\b)/.test(readFileSync(file, 'utf8'))
    })
    expect(violations).toEqual([])
  })

  it('leaks no raw z-index above the named toast layer in any non-test source file', () => {
    // Every layer above --z-toast (85) must be a named token, never an unnamed arbitrary value.
    const files = walkFiles('src').filter(
      (f) => (f.endsWith('.tsx') || f.endsWith('.ts')) && !/\.test\.tsx?$/.test(f),
    )
    const violations: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8') as string
      for (const m of text.matchAll(/z-\[(\d{2,3})\]/g)) {
        if (Number(m[1]) > 85) violations.push(`${file}: z-[${m[1]}]`)
      }
    }
    expect(violations, `unnamed layer above the toast lane: ${violations.join(', ')}`).toEqual([])
    // The named tokens that replace them must actually exist and be consumed.
    expect(css).toMatch(/--z-nested-popover\s*:\s*90;/)
    const consumers = files.filter((f) => (readFileSync(f, 'utf8') as string).includes('var(--z-nested-popover)'))
    expect(consumers.length).toBeGreaterThan(0)
  })
})
