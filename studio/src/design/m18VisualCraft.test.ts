// @ts-expect-error Node built-in is available in the Vitest runtime
import { readdirSync, readFileSync, statSync } from 'node:fs'
// @ts-expect-error Node built-in is available in the Vitest runtime
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = 'src'
const cssSource = readFileSync('src/index.css', 'utf8') as string

const THEME_NAMES = ['light', 'dark', 'sage', 'sand', 'midnight'] as const
type ThemeName = (typeof THEME_NAMES)[number]
type RGB = [number, number, number]

const DEAD_ALIAS_TOKENS = [
  '--surface',
  '--bg-card',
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

const ALLOWED_BORDER_DASHED_FILES = new Set([
  'LibraryDropOverlay.tsx',
  'CaptureTabFields.tsx',
  'VaultOverviewPanel.tsx',
  'TagGalleryCard.tsx',
  'CanvasNodeCard.tsx',
  'LiveMarkdownEditor.tsx',
])

function walkFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir) as string[]) {
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      out.push(...walkFiles(full))
    } else {
      out.push(full)
    }
  }
  return out
}

function isTestFile(filePath: string): boolean {
  return (
    filePath.endsWith('.test.ts') ||
    filePath.endsWith('.test.tsx') ||
    filePath.endsWith('.spec.ts') ||
    filePath.endsWith('.spec.tsx')
  )
}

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

function parseHexRGB(raw: string): RGB {
  const hex = raw.trim().slice(1)
  return [
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255,
  ]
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

const allFiles = walkFiles(SRC_ROOT).sort()
const nonTestCodeFiles = allFiles.filter(
  (f) => (f.endsWith('.ts') || f.endsWith('.tsx')) && !isTestFile(f),
)
const nonTestTsxFiles = nonTestCodeFiles.filter((f) => f.endsWith('.tsx'))

describe('M18 #50 Visual Craft & Accessibility Regression Contract', () => {
  it('enforces 5-theme WCAG 2.1 contrast thresholds (>= 4.5:1)', () => {
    for (const name of THEME_NAMES) {
      const t = extractThemeBlock(cssSource, name)
      for (const inkKey of ['--ink', '--ink-2', '--ink-3'] as const) {
        const ink = parseHexRGB(t[inkKey])
        for (const bgKey of ['--bg-canvas', '--bg-surface', '--bg-elevated'] as const) {
          const bg = parseHexRGB(t[bgKey])
          expect(contrastRatio(ink, bg), `${name} ${inkKey} on ${bgKey}`).toBeGreaterThanOrEqual(4.5)
        }
      }
      expect(
        contrastRatio(parseHexRGB(t['--accent-fg']), parseHexRGB(t['--accent'])),
        `${name} --accent-fg on --accent`,
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(parseHexRGB(t['--signal-fg']), parseHexRGB(t['--signal'])),
        `${name} --signal-fg on --signal`,
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('has 0 hardcoded #2563eb / #2D6AE6 literals in non-test .ts/.tsx files', () => {
    const violations: string[] = []
    for (const file of nonTestCodeFiles) {
      const content = readFileSync(file, 'utf8') as string
      if (/#(?:2563eb|2d6ae6)\b/i.test(content)) {
        violations.push(relative(SRC_ROOT, file))
      }
    }
    expect(violations, `Hardcoded legacy blue hex found in: ${violations.join(', ')}`).toEqual([])
  })

  it('has 0 dead compatibility alias tokens in studio/src/index.css or non-test .ts/.tsx', () => {
    const tokenPattern = new RegExp(
      `(?:var\\(|\\s|^)(${DEAD_ALIAS_TOKENS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=[:),;\\s])`,
      'm',
    )
    const violations: string[] = []
    if (tokenPattern.test(cssSource)) violations.push('index.css')
    for (const file of nonTestCodeFiles) {
      const content = readFileSync(file, 'utf8') as string
      if (tokenPattern.test(content)) {
        violations.push(relative(SRC_ROOT, file))
      }
    }
    expect(violations, `Dead compatibility tokens found in: ${violations.join(', ')}`).toEqual([])
  })

  it('keeps every non-test .tsx file <= 400 lines', () => {
    const oversized: string[] = []
    for (const file of nonTestTsxFiles) {
      const lines = (readFileSync(file, 'utf8') as string).split('\n').length
      if (lines > 400) {
        oversized.push(`${relative(SRC_ROOT, file)} (${lines})`)
      }
    }
    expect(oversized, `Oversized .tsx files (> 400 lines): ${oversized.join(', ')}`).toEqual([])
  })

  it('has 0 native <select> elements in non-test .tsx files', () => {
    const violations: string[] = []
    for (const file of nonTestTsxFiles) {
      const content = readFileSync(file, 'utf8') as string
      if (/<select(\s|>|$)/i.test(content)) {
        violations.push(relative(SRC_ROOT, file))
      }
    }
    expect(violations, `Native <select> found in: ${violations.join(', ')}`).toEqual([])
  })

  it('allows border-dashed ONLY on true dropzone/upload/frame interactive surfaces', () => {
    const violations: string[] = []
    for (const file of nonTestTsxFiles) {
      const base = file.split('/').pop() ?? file
      if (ALLOWED_BORDER_DASHED_FILES.has(base)) continue
      const content = readFileSync(file, 'utf8') as string
      if (/\bborder-dashed\b/.test(content)) {
        violations.push(relative(SRC_ROOT, file))
      }
    }
    expect(
      violations,
      `Non-dropzone border-dashed found in: ${violations.join(', ')}`,
    ).toEqual([])
  })

  it('has 0 nested .weft-paper containers in CSS or JSX', () => {
    expect(cssSource).not.toMatch(/\.weft-paper\s+\.weft-paper/)
    const violations: string[] = []
    for (const file of nonTestTsxFiles) {
      const content = readFileSync(file, 'utf8') as string
      if (!content.includes('weft-paper')) continue
      const stripped = content.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
      const matches = [...stripped.matchAll(/className\s*=\s*["'{][^"'{}]*weft-paper[^"'{}]*/g)]
      if (matches.length <= 1) continue
      // Flag only if two className="...weft-paper..." appear without a closing/branch boundary between them
      for (let i = 0; i < matches.length - 1; i += 1) {
        const between = stripped.slice(matches[i].index ?? 0, matches[i + 1].index ?? 0)
        if (!between.includes('return (') && !between.includes(') : (') && !between.includes('</div>')) {
          violations.push(relative(SRC_ROOT, file))
          break
        }
      }
    }
    expect(violations, `Nested .weft-paper found in: ${violations.join(', ')}`).toEqual([])
  })
})
