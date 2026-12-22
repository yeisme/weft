import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guards the container-aware layout contract.
 *
 * Page content does not live in the window: it gets the window minus the left rail (~216px) and the
 * right drawer (340px by default, resizable up to 680px). Tailwind's viewport variants (`lg:`, `xl:`,
 * `2xl:`) are evaluated against the window, so a three-column grid keyed on `xl:` happily renders
 * three cards inside a ~540px column. Page content therefore uses container variants (`@md:`,
 * `@min-[650px]:` ...) on LEAF layout wrappers, and this test fails when a viewport variant creeps
 * back into `features/**`. jsdom has no layout, so like `tokenContract.test.ts` this reads source.
 *
 * Out of scope on purpose: `sm:` / `md:` (mobile-vs-desktop chrome), `max-md:`, and everything under
 * `app/**` (shell chrome stays viewport-based).
 */

function walkFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir) as string[]) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walkFiles(full))
    else out.push(full)
  }
  return out
}

const featureSources = walkFiles('src/features').filter(
  (f) => f.endsWith('.tsx') && !/\.test\.tsx$/.test(f),
)

/**
 * A viewport breakpoint utility: `lg:grid-cols-2`, `xl:inline`, `2xl:inline-flex`, `hover:lg:flex`,
 * `max-xl:hidden`. The character after the colon must be a utility start, so object keys such as
 * `{ lg: 20 }` (a size map, not a class) do not match.
 */
const VIEWPORT_UTILITY = /(?:^|[\s"'`(])(?:[a-z0-9-]+:)*(?:max-)?(?:lg|xl|2xl):[a-z![-]/g

/** Distinct viewport utilities in `text` (`matchAll` clones the regex, so there is no lastIndex state). */
const viewportHits = (text: string): string[] => [
  ...new Set([...text.matchAll(VIEWPORT_UTILITY)].map((m) => m[0].trim())),
]

/** Container variants: `@md:`, `@2xl:`, `@min-[650px]:`, `@max-[759px]:`, `@lg/name:`. */
const CONTAINER_VARIANT = /(?:^|[\s"'`(])(?:[a-z0-9-]+:)*@(?:(?:min|max)-\[\d+px\]|[a-z0-9]+(?:\/[\w-]+)?):/

/** `@container` class or a `container-type` declaration. */
const CONTAINER_DECLARATION = /(?:^|[\s"'`])@container(?:\/[\w-]+)?(?=[\s"'`])|container-type\s*:/

/**
 * Files that still use viewport variants, each with the reason. An entry must disappear once its
 * file is converted: the "stale entries" test below fails when it no longer matches anything.
 */
const ALLOWLIST: Record<string, string> = {
  'src/features/monetize/CloudDeployPanel.tsx': 'being deleted by export-only-sharing',
  'src/features/monetize/MonetizePage.tsx': 'being deleted by export-only-sharing',
  'src/features/monetize/PricingLicenseCalculator.tsx': 'being deleted by export-only-sharing',
}

const norm = (file: string) => file.split('\\').join('/')

describe('container-aware layout contract', () => {
  it('uses no viewport lg:/xl:/2xl: utilities in features/** (container variants instead)', () => {
    const violations: string[] = []
    for (const file of featureSources) {
      if (ALLOWLIST[norm(file)]) continue
      const text = readFileSync(file, 'utf8') as string
      const hits = viewportHits(text)
      if (hits.length > 0) violations.push(`${norm(file)}: ${hits.join(' ')}`)
    }
    expect(
      violations,
      `Page content is laid out by its column, not the window. Replace with a container variant on the ` +
        `nearest leaf wrapper (add \`@container\` there), e.g. \`@md:grid-cols-2\` / \`@min-[650px]:grid-cols-4\`:\n` +
        violations.join('\n'),
    ).toEqual([])
  })

  it('keeps the allowlist honest: an entry whose file is converted must be dropped', () => {
    const stale: string[] = []
    for (const file of Object.keys(ALLOWLIST)) {
      // A deleted file is simply gone (monetize is being removed by another lane); only a file that
      // still exists but has nothing left to convert makes its entry stale.
      if (!existsSync(file)) continue
      const text = readFileSync(file, 'utf8') as string
      if (viewportHits(text).length === 0) stale.push(`${file}: no viewport utility left, drop the entry`)
    }
    expect(stale, `stale allowlist entries:\n${stale.join('\n')}`).toEqual([])
  })

  it('recognises the shapes that caused the bug and ignores look-alikes', () => {
    // Guard the regex itself: it must catch the shapes that caused the original bug and ignore keys.
    const probe = (s: string) => viewportHits(s).length > 0
    expect(probe('class="grid xl:grid-cols-3"')).toBe(true)
    expect(probe("'hidden 2xl:inline-flex'")).toBe(true)
    expect(probe('hover:lg:flex')).toBe(true)
    expect(probe('max-xl:hidden')).toBe(true)
    expect(probe('className="@2xl:grid-cols-3 @min-[650px]:flex"')).toBe(false)
    expect(probe('const SIZE = { lg: 20, xl: 24 }')).toBe(false)
    expect(probe('sm:grid-cols-2 md:flex max-md:hidden')).toBe(false)
  })

  it('has a container ancestor wherever container variants are used (same feature directory)', () => {
    // A container variant with no `@container` anywhere in its feature silently never matches.
    const orphans: string[] = []
    const dirHasContainer = new Map<string, boolean>()
    const hasContainer = (dir: string) => {
      const cached = dirHasContainer.get(dir)
      if (cached !== undefined) return cached
      const found = walkFiles(dir).some(
        (f) =>
          (f.endsWith('.tsx') || f.endsWith('.css')) &&
          !/\.test\.tsx$/.test(f) &&
          CONTAINER_DECLARATION.test(readFileSync(f, 'utf8') as string),
      )
      dirHasContainer.set(dir, found)
      return found
    }
    for (const file of featureSources) {
      const text = readFileSync(file, 'utf8') as string
      if (!CONTAINER_VARIANT.test(text)) continue
      // features/<name>/...: the container lives in the same feature
      const feature = norm(dirname(file)).split('/').slice(0, 3).join('/')
      if (!hasContainer(feature)) orphans.push(`${norm(file)} (no @container in ${feature})`)
    }
    expect(orphans, `container variants without any container:\n${orphans.join('\n')}`).toEqual([])
  })

  it('keeps container-type off the shell stage and the PageFrame root', () => {
    // 44 files use `position: fixed`; a container on a page-level root can change what a fixed (or
    // absolute) descendant is positioned against in some engines, and the desktop shell runs on the
    // system WebView. Containers live on leaf layout wrappers only, so the stage stays plain.
    const roots = ['src/app/AppShell.tsx', 'src/components/ui/PageFrame.tsx']
    const offenders = roots.filter((f) => CONTAINER_DECLARATION.test(readFileSync(f, 'utf8') as string))
    expect(offenders, `container on a page-level root: ${offenders.join(', ')}`).toEqual([])

    const css = readFileSync('src/index.css', 'utf8') as string
    const stageRule = [...css.matchAll(/(\.weft-(?:stage|canvas|center-stage)[^{]*)\{([^}]*)\}/g)].filter((m) =>
      /container-type/.test(m[2]),
    )
    expect(stageRule.map((m) => m[1].trim()), 'index.css stage/canvas rules must not set container-type').toEqual([])
  })
})
