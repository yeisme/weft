import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve('src')
const files = new Set(readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name)).map((name) => path.join(SRC, name)))

/** What a file brings along as soon as it is loaded: its static imports, without the ones that are only types. */
function brings(file: string): string[] {
  const found: string[] = []
  for (const [, type, names = '', from] of readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s+(type\s+)?([^'"]*?from\s+)?['"]([^'"]+)['"]/gm)) {
    const inner = /\{([^}]*)\}/.exec(names)?.[1].split(',').map((name) => name.trim()).filter(Boolean)
    const onlyTypes = inner?.every((name) => name.startsWith('type ')) && !names.replace(/\{[^}]*\}|from|[\s,]/g, '')
    if (type || onlyTypes) continue
    if (!from.startsWith('.')) { found.push(from); continue }
    const at = path.resolve(path.dirname(file), from)
    const hit = [at, `${at}.ts`, `${at}.tsx`, path.join(at, 'index.ts'), path.join(at, 'index.tsx')].find((name) => files.has(name))
    if (hit) found.push(hit)
  }
  return found
}

describe('What every page waits for', () => {
  it('leaves the parsers and players to the pages that use them', () => {
    const first = path.join(SRC, 'main.tsx')
    const cameFrom = new Map<string, string>([[first, '']])
    for (const file of cameFrom.keys()) {
      if (!files.has(file)) continue
      for (const next of brings(file)) if (!cameFrom.has(next)) cameFrom.set(next, file)
    }
    const way = (name: string): string => (name ? `${path.relative(SRC, name)} ← ${way(cameFrom.get(name) ?? '')}` : 'the start')
    const heavy = ['yaml', 'katex', 'jszip', 'qrcode', path.join(SRC, 'components/markdown/markdownBlocks.ts'), path.join(SRC, 'components/markdown/WeftMarkdown.tsx')]
    expect(cameFrom.size).toBeGreaterThan(100)
    expect(heavy.filter((name) => cameFrom.has(name)).map(way)).toEqual([])
  })
})
