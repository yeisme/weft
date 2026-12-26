import { studioThemeSource } from '../test/studioThemeSource'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guards the token *contract* between `index.css` and its consumers: a CSS variable that is
 * referenced but never defined is an invalid declaration that silently drops at computed-value
 * time, so the element falls back to an inherited value with no error anywhere. jsdom cannot
 * catch this (it does not resolve the cascade), so this test resolves it by reading the source.
 */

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

const nonTestSource = walkFiles('src').filter(
  (f) => (f.endsWith('.tsx') || f.endsWith('.ts')) && !/\.test\.tsx?$/.test(f),
)

/** Every `--name` declared in `index.css` (any block). */
const definedTokens = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]))

/** Token families whose definitions are mandated by the design system. */
const REQUIRED_FAMILIES: Record<string, RegExp> = {
  'ui type scale': /^--text-(micro|meta|ui|body|emph|title|section|hero|display)$/,
  'type line heights': /^--leading-(micro|meta|ui|body|emph|title|section|hero|display)$/,
  'motion durations': /^--dur-(micro|popover|drawer|sheet)$/,
  'semantic radii': /^--radius-(micro|chip|control-sm|control|card|stage|overlay|art|sheet|pill)$/,
  'named z layers': /^--z-(card-overlay|header|canvas-tool|edge-sensor|peek-drawer|batch-dock|mobile-nav|mini-player|agent-layer|lightbox-stage|lightbox|mobile-drawer|sheet|modal|popover|canvas-popover|toast|nested-popover)$/,
}

describe('design token contract', () => {
  it('defines every mandated token family in index.css', () => {
    // Each family regex is `^--prefix(alt|alt|...)$`; unpack its alternatives into concrete names.
    for (const [family, re] of Object.entries(REQUIRED_FAMILIES)) {
      const open = re.source.lastIndexOf('(')
      const close = re.source.lastIndexOf(')')
      const prefix = re.source.slice(1, open)
      for (const alt of re.source.slice(open + 1, close).split('|')) {
        const token = `${prefix}${alt}`
        expect(definedTokens.has(token), `${family}: missing ${token}`).toBe(true)
      }
    }
  })

  it('defines every --text-* / --leading-* token that source files consume', () => {
    // The regression that motivated this gate: three music headings referenced --text-display,
    // --text-hero and --text-emph while index.css defined no type scale at all.
    const used = new Set<string>()
    for (const file of nonTestSource) {
      const text = readFileSync(file, 'utf8') as string
      for (const m of text.matchAll(/var\((--(?:text|leading)-[a-z-]+)/g)) used.add(m[1])
    }
    expect(used.size, 'expected at least one type-scale consumer').toBeGreaterThan(0)
    const undefinedUsed = [...used].filter((t) => !definedTokens.has(t))
    expect(undefinedUsed, `referenced but never defined: ${undefinedUsed.join(', ')}`).toEqual([])
  })

  it('never references undefined semantic status tokens (--warn, --warning, --success)', () => {
    const forbidden = ['--warn', '--warning', '--success'] as const
    const violations: string[] = []
    for (const file of nonTestSource) {
      const text = readFileSync(file, 'utf8') as string
      for (const tok of forbidden) {
        if (new RegExp(`var\\(${tok}(?:\\s*,|\\s*\\))`).test(text)) {
          violations.push(`${file}: ${tok}`)
        }
      }
    }
    expect(violations, `undefined semantic tokens referenced: ${violations.join(', ')}`).toEqual([])
  })
})
