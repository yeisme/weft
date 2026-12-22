import { hexToRgb, relativeLuminance } from '../vault/media/colorSpace'
import type { StyleGuideDTO } from '../../api/endpoints/v3Interop'

/**
 * Pure helpers behind the V3 specimen surfaces: style-guide plates, the design-system specimen
 * board, the DTCG / BrandKit live preview and the Lint AutoFix diff. No React, so every rule here
 * is unit-testable. Colours shown on a specimen always come from data, never from this file.
 */

// ---- Contrast -------------------------------------------------------------------------------

export type WcagGrade = 'AAA' | 'AA' | 'AA-large' | 'fail'

/** WCAG 2.1 contrast ratio of two hex colours, or null when either is not a plain `#rgb` / `#rrggbb`. */
export function contrastRatio(a: string | undefined, b: string | undefined): number | null {
  const ra = a ? hexToRgb(a) : null
  const rb = b ? hexToRgb(b) : null
  if (!ra || !rb) return null
  const [hi, lo] = [relativeLuminance(ra), relativeLuminance(rb)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Body-text grade: AAA ≥ 7, AA ≥ 4.5, large text only ≥ 3, otherwise a fail. */
export function wcagGrade(ratio: number): WcagGrade {
  if (ratio >= 7) return 'AAA'
  if (ratio >= 4.5) return 'AA'
  if (ratio >= 3) return 'AA-large'
  return 'fail'
}

export function formatRatio(ratio: number): string {
  return `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`
}

const isHex = (c: string) => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim())

/** True when the colour is light enough that ink on it should be dark. */
export function isLightHex(hex: string): boolean {
  const rgb = hexToRgb(hex)
  return rgb ? relativeLuminance(rgb) > 0.36 : true
}

// ---- Style-guide plates ---------------------------------------------------------------------

export interface SpecimenPalette {
  ground: string
  /** A middle tone for panels and tiles; the ground again when the guide gives only two colours. */
  surface: string
  ink: string
  accent: string
  /** True when no hint was legible on the ground and the ink was mixed from it instead. */
  inkDerived: boolean
}

/**
 * Roles for a guide's `palette_hint` (`[ground, ink-or-surface, accent]`). The middle colour is the
 * ink only when it reads on the ground (≥ 4.5:1); otherwise it is a surface and the ink is mixed from
 * the ground towards black or white, so a "slate + slate + periwinkle" palette still has legible text.
 */
export function specimenPalette(hints: readonly string[] | undefined): SpecimenPalette | null {
  const hex = (hints ?? []).map((c) => c.trim()).filter(isHex)
  if (hex.length === 0) return null
  const ground = hex[0]
  const middle = hex.length >= 3 ? hex[1] : undefined
  const accent = hex.length >= 2 ? hex[hex.length - 1] : ground
  const middleReads = middle !== undefined && (contrastRatio(ground, middle) ?? 0) >= 4.5
  const mixed = isLightHex(ground)
    ? `color-mix(in oklab, ${ground} 10%, black)`
    : `color-mix(in oklab, ${ground} 8%, white)`
  return {
    ground,
    surface: middle && !middleReads ? middle : ground,
    ink: middleReads ? middle : mixed,
    accent,
    inkDerived: !middleReads,
  }
}

export type SpecimenMotif =
  | 'grid'
  | 'slate'
  | 'linen'
  | 'brutal'
  | 'bento'
  | 'cjk'
  | 'ledger'
  | 'folio'
  | 'terminal'
  | 'gallery'
  | 'plain'
export type SpecimenFace = 'serif' | 'sans' | 'mono'

export interface SpecimenRecipe {
  motif: SpecimenMotif
  face: SpecimenFace
}

const BUILTIN_RECIPES: Record<string, SpecimenRecipe> = {
  'swiss-editorial': { motif: 'grid', face: 'serif' },
  'linear-dark': { motif: 'slate', face: 'sans' },
  'warm-atelier': { motif: 'linen', face: 'serif' },
  'brutalist-mono': { motif: 'brutal', face: 'mono' },
  'bento-saas': { motif: 'bento', face: 'sans' },
  'magazine-cjk': { motif: 'cjk', face: 'serif' },
  'fintech-crisp': { motif: 'ledger', face: 'sans' },
  'tactile-paper': { motif: 'folio', face: 'serif' },
  'terminal-craft': { motif: 'terminal', face: 'mono' },
  'minimal-portfolio': { motif: 'gallery', face: 'sans' },
}

/** How a guide's plate is drawn: the ten built-ins have their own motif, a pack guide is read from its tags. */
export function specimenRecipe(guide: Pick<StyleGuideDTO, 'slug' | 'category' | 'tags'>): SpecimenRecipe {
  const known = BUILTIN_RECIPES[guide.slug]
  if (known) return known
  const words = new Set([guide.category, ...(guide.tags ?? [])].map((w) => w?.toLowerCase().trim()).filter(Boolean))
  const has = (...keys: string[]) => keys.some((k) => words.has(k))
  if (has('terminal', 'cli', 'tui', 'console')) return { motif: 'terminal', face: 'mono' }
  if (has('brutalist', 'monospace', 'mono')) return { motif: 'brutal', face: 'mono' }
  if (has('cjk', 'chinese', 'bilingual')) return { motif: 'cjk', face: 'serif' }
  if (has('fintech', 'finance', 'ledger')) return { motif: 'ledger', face: 'sans' }
  if (has('dark', 'slate')) return { motif: 'slate', face: 'sans' }
  if (has('bento', 'dashboard', 'saas')) return { motif: 'bento', face: 'sans' }
  if (has('portfolio', 'gallery', 'showcase')) return { motif: 'gallery', face: 'sans' }
  if (has('paper', 'folio', 'archive')) return { motif: 'folio', face: 'serif' }
  if (has('atelier', 'craft', 'warm')) return { motif: 'linen', face: 'serif' }
  if (has('editorial', 'magazine', 'grid', 'print')) return { motif: 'grid', face: 'serif' }
  return { motif: 'plain', face: 'sans' }
}

// ---- DTCG / BrandKit live preview -----------------------------------------------------------

export interface DtcgPreview {
  total: number
  byType: Array<{ type: string; count: number }>
  colors: Array<{ path: string; hex: string }>
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/**
 * Walks a W3C DTCG document the way the importer does: a node with `$value` is a token, `$type`
 * inherits from the nearest group, and `{group.token}` aliases resolve (up to 8 hops) before a colour
 * is shown. Only plain hex colours make it into the swatch strip.
 */
export function previewDtcgTokens(doc: unknown): DtcgPreview {
  const tokens = new Map<string, { type: string; value: unknown }>()
  const walk = (node: unknown, path: string[], inherited: string) => {
    if (!isRecord(node) || path.length > 12) return
    const type = typeof node.$type === 'string' ? node.$type : inherited
    if ('$value' in node) {
      tokens.set(path.join('.'), { type: type || 'unknown', value: node.$value })
      return
    }
    for (const [key, child] of Object.entries(node)) if (!key.startsWith('$')) walk(child, [...path, key], type)
  }
  walk(doc, [], '')
  const resolve = (value: unknown, hops = 0): unknown => {
    if (typeof value !== 'string' || hops > 8) return value
    const alias = /^\{([^{}]+)\}$/.exec(value.trim())
    return alias ? resolve(tokens.get(alias[1])?.value, hops + 1) : value
  }
  const counts = new Map<string, number>()
  const colors: DtcgPreview['colors'] = []
  for (const [path, token] of tokens) {
    counts.set(token.type, (counts.get(token.type) ?? 0) + 1)
    const value = resolve(token.value)
    if (token.type === 'color' && typeof value === 'string' && isHex(value)) colors.push({ path, hex: value.trim() })
  }
  const byType = [...counts.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type))
  return { total: tokens.size, byType, colors }
}

/** Distinct hex colours in pasted HTML / CSS, most frequent first: what a brand kit extraction will see. */
export function sniffHtmlColors(html: string, limit = 12): string[] {
  const counts = new Map<string, number>()
  for (const m of html.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const hex = m[0].toUpperCase()
    counts.set(hex, (counts.get(hex) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([hex]) => hex)
}

// ---- Lint AutoFix diff ----------------------------------------------------------------------

export interface PatchToken {
  kind: 'color' | 'var'
  value: string
}

/** The colours and CSS custom properties a patch line mentions, in order, without repeats. */
export function patchTokens(text: string): PatchToken[] {
  const out: PatchToken[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|var\(\s*(--[\w-]+)\s*[,)]/gi)) {
    const token: PatchToken = m[1] ? { kind: 'var', value: m[1] } : { kind: 'color', value: m[0] }
    const key = `${token.kind}:${token.value.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(token)
  }
  return out.slice(0, 6)
}
