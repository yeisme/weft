import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The parts every page is built from live in one style sheet. A page adds to them, it does not make up another thing by the
 * same name: two such classes painted each other's controls all over Studio before, and nothing but a look at the page told.
 */
const KIT = 'src/components/page/page.css'

function sheets(dir: string): string[] {
  return (readdirSync(dir) as string[]).flatMap((entry) => {
    const full = join(dir, entry)
    return statSync(full).isDirectory() ? sheets(full) : full.endsWith('.css') ? [full] : []
  })
}

const read = (file: string) => (readFileSync(file, 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')

/** Classes that a sheet styles on their own, as `.name {` or `.name, …`, and not as part of something else. */
function owned(css: string): Set<string> {
  const names = new Set<string>()
  for (const [, all] of css.matchAll(/([^{}]+)\{/g)) {
    // What stands inside `:not(…)` or `:is(…)` is a condition, not a name that is given.
    let selectors = all
    while (/\([^()]*\)/.test(selectors)) selectors = selectors.replace(/\([^()]*\)/g, '')
    for (const selector of selectors.split(',')) {
      const name = /^\s*\.(weft-[a-z0-9-]+)\s*$/.exec(selector)?.[1]
      if (name) names.add(name)
    }
  }
  return names
}

describe('the kit of a page', () => {
  it('owns its names: no other style sheet defines the same thing again', () => {
    const kit = owned(read(KIT))
    expect(kit.size).toBeGreaterThan(20)
    // What a phone or a narrow pane changes about them is said where the page says it.
    const allowed: Record<string, readonly string[]> = { 'src/features/tasks/atelierTasks.css': ['weft-write'] }
    for (const file of sheets('src').filter((name) => name !== KIT)) {
      const twice = [...owned(read(file))].filter((name) => kit.has(name) && !allowed[file]?.includes(name))
      expect(twice, file).toEqual([])
    }
  })

  it('lies in the layer of components, so that a page and a utility can change it', () => {
    const outside = read(KIT).replace(/@layer components \{[\s\S]*\n\}/, '')
    expect(outside.trim()).toBe('')
  })

  it.each(['weft-tabs', 'weft-plate', 'weft-line', 'weft-block'])('gives .%s to one sheet only', (name) => {
    expect(sheets('src').filter((file) => owned(read(file)).has(name)).length).toBeLessThanOrEqual(1)
  })
})
