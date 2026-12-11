import { useCallback, useSyncExternalStore, type CSSProperties } from 'react'

/**
 * Document typography preference (#26) — `weft-doc-typography:v1`.
 * Persisted as `{v:1, family, size, measure}`; a corrupt or unknown-version payload falls back
 * to the default and is rewritten on the next change (never stores content, tokens or ids).
 */
export type DocFamily = 'sans' | 'serif' | 'mono'
export type DocSize = 'compact' | 'comfortable' | 'generous'
export type DocMeasure = 680 | 820 | 100

export interface DocTypography {
  v: 1
  family: DocFamily
  size: DocSize
  measure: DocMeasure
}

export const DOC_TYPOGRAPHY_KEY = 'weft-doc-typography:v1'
export const DEFAULT_DOC_TYPOGRAPHY: DocTypography = {
  v: 1,
  family: 'sans',
  size: 'comfortable',
  measure: 820,
}

export const DOC_FAMILIES: readonly DocFamily[] = ['sans', 'serif', 'mono']
export const DOC_SIZES: readonly DocSize[] = ['compact', 'comfortable', 'generous']
export const DOC_MEASURES: readonly DocMeasure[] = [680, 820, 100]

/** Design system §3.3 reading tiers: body px, line-height, paragraph gap (em). */
export const DOC_SIZE_METRICS: Record<DocSize, { px: number; leading: number; paraGap: number }> = {
  compact: { px: 14, leading: 1.65, paraGap: 0.75 },
  comfortable: { px: 16, leading: 1.72, paraGap: 0.8 },
  generous: { px: 18, leading: 1.75, paraGap: 0.85 },
}

const FONT_STACK: Record<DocFamily, string> = {
  sans: 'var(--font-sans)',
  serif: 'var(--font-serif)',
  mono: 'var(--font-mono)',
}

function isFamily(v: unknown): v is DocFamily {
  return v === 'sans' || v === 'serif' || v === 'mono'
}
function isSize(v: unknown): v is DocSize {
  return v === 'compact' || v === 'comfortable' || v === 'generous'
}
function isMeasure(v: unknown): v is DocMeasure {
  return v === 680 || v === 820 || v === 100
}

export function parseDocTypography(raw: string | null | undefined): DocTypography {
  if (!raw) return DEFAULT_DOC_TYPOGRAPHY
  try {
    const data = JSON.parse(raw) as Partial<DocTypography> | null
    if (!data || data.v !== 1 || !isFamily(data.family) || !isSize(data.size) || !isMeasure(data.measure)) {
      return DEFAULT_DOC_TYPOGRAPHY
    }
    return { v: 1, family: data.family, size: data.size, measure: data.measure }
  } catch {
    return DEFAULT_DOC_TYPOGRAPHY
  }
}

function readStored(): DocTypography {
  try {
    return parseDocTypography(typeof localStorage !== 'undefined' ? localStorage.getItem(DOC_TYPOGRAPHY_KEY) : null)
  } catch {
    return DEFAULT_DOC_TYPOGRAPHY
  }
}

const listeners = new Set<() => void>()
let cached: DocTypography | null = null

export function loadDocTypography(): DocTypography {
  if (cached === null) cached = readStored()
  return cached
}

export function saveDocTypography(next: DocTypography): void {
  cached = next
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(DOC_TYPOGRAPHY_KEY, JSON.stringify(next))
  } catch {
    // Storage may be unavailable (private mode, quota); the in-memory copy still applies.
  }
  for (const listener of listeners) listener()
}

/** Test helper: forget the cached value so the next read hits storage again. */
export function resetDocTypographyCache(): void {
  cached = null
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useDocTypography(): [DocTypography, (next: DocTypography) => void] {
  const value = useSyncExternalStore(subscribe, loadDocTypography, () => DEFAULT_DOC_TYPOGRAPHY)
  const set = useCallback((next: DocTypography) => saveDocTypography(next), [])
  return [value, set]
}

/**
 * Scoped stylesheet for the `.weft-doc` canvas. Only the Build document canvas reads the
 * typography preference (design system §3.3); `.weft-prose` elsewhere keeps compact sizes.
 * Specificity `.weft-doc .weft-prose` overrides the global `.weft-prose` base.
 */
function measureCss(measure: DocMeasure): string {
  return measure === 100 ? '100%' : `${measure}px`
}

export function buildDocTypographyCss(typo: DocTypography): string {
  const m = DOC_SIZE_METRICS[typo.size]
  const measure = measureCss(typo.measure)
  const font = FONT_STACK[typo.family]
  return [
    `.weft-doc .weft-prose{font-family:${font};font-size:${m.px}px;line-height:${m.leading};}`,
    `.weft-doc .weft-prose p{margin:${m.paraGap}em 0;}`,
    `.weft-doc .weft-prose h1{font-size:1.75em;letter-spacing:-0.02em;}`,
    `.weft-doc .weft-prose h2{font-size:1.375em;}`,
    `.weft-doc .weft-prose h3{font-size:1.125em;}`,
    `.weft-doc .weft-prose h4{font-size:1em;}`,
    `.weft-doc .weft-doc-measure{max-width:${measure};}`,
    `.weft-doc{--doc-measure:${measure};}`,
  ].join('\n')
}

/** Inline style + data attributes for the canvas wrapper. */
export function docCanvasStyle(typo: DocTypography): {
  style: CSSProperties
  'data-doc-family': string
  'data-doc-size': string
  'data-doc-measure': string
} {
  const m = DOC_SIZE_METRICS[typo.size]
  return {
    style: { fontFamily: FONT_STACK[typo.family], fontSize: m.px, lineHeight: m.leading },
    'data-doc-family': typo.family,
    'data-doc-size': typo.size,
    'data-doc-measure': String(typo.measure),
  }
}
