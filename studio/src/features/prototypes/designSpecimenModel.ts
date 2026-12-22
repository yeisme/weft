import type { DesignSystemDTO } from '../../api/endpoints/prototypes'
import type { V3InteropKey, V3InteropT } from '../../i18n/v3InteropCopy'
import { contrastRatio, wcagGrade, type WcagGrade } from '../ai/v3SpecimenModel'

/** Pure rules behind the design-system specimen board; colours always come from the system's own tokens. */

export interface ContrastPair {
  key: V3InteropKey
  fg: string
  bg: string
  ratio: number
  grade: WcagGrade
}

const PAIRS: Array<{ key: V3InteropKey; fg: string; bg: string }> = [
  { key: 'spec.pairInkGround', fg: 'ink', bg: 'bg' },
  { key: 'spec.pairInkSurface', fg: 'ink', bg: 'surface' },
  { key: 'spec.pairMuted', fg: 'ink_muted', bg: 'surface' },
  { key: 'spec.pairPrimary', fg: 'primary_fg', bg: 'primary' },
]

/** The four text pairs a design system lives or dies by, graded against WCAG 2.1; unknown colours are skipped. */
export function contrastPairs(ds: Pick<DesignSystemDTO, 'tokens'>): ContrastPair[] {
  const c = ds.tokens?.colors ?? {}
  const out: ContrastPair[] = []
  for (const p of PAIRS) {
    const ratio = contrastRatio(c[p.fg], c[p.bg])
    if (ratio !== null) out.push({ key: p.key, fg: c[p.fg], bg: c[p.bg], ratio, grade: wcagGrade(ratio) })
  }
  return out
}

const META_KEY: Record<string, V3InteropKey> = {
  light: 'spec.modeLight',
  dark: 'spec.modeDark',
  compact: 'spec.densityCompact',
  comfortable: 'spec.densityComfortable',
}

/** Colour mode and density in words; a value the contract does not name is shown as written. */
export function systemMetaLabels(ds: Pick<DesignSystemDTO, 'tokens'>, t: V3InteropT): string[] {
  const mode = ds.tokens?.color_mode || 'light'
  const density = ds.tokens?.spacing?.density
  const labels = [META_KEY[mode] ? t(META_KEY[mode]) : t('spec.mode', { mode })]
  if (density) labels.push(META_KEY[density] ? t(META_KEY[density]) : t('spec.density', { value: density }))
  return labels
}

/** `"Iowan Old Style", Georgia, serif` → `Iowan Old Style`. */
export function primaryFamily(stack: string | undefined): string {
  const first = (stack ?? '').split(',')[0]?.trim().replace(/^["']|["']$/g, '')
  return first || ''
}

const ROLE_ORDER = ['bg', 'surface', 'surface_alt', 'ink', 'ink_muted', 'primary', 'primary_fg', 'accent', 'line', 'ok', 'warn', 'danger', 'focus']

/** Every colour token, semantic roles first in reading order, then the rest alphabetically. */
export function specimenColors(ds: Pick<DesignSystemDTO, 'tokens'>): Array<{ key: string; hex: string }> {
  const c = ds.tokens?.colors ?? {}
  const keys = [...ROLE_ORDER.filter((k) => c[k]), ...Object.keys(c).filter((k) => !ROLE_ORDER.includes(k)).sort()]
  return keys.map((key) => ({ key, hex: String(c[key]).trim() })).filter((s) => s.hex !== '')
}

/** The radius scale as `[label, value]`, smallest first; the pill radius is left out (it is not a corner). */
export function specimenRadii(ds: Pick<DesignSystemDTO, 'tokens'>): Array<[string, string]> {
  const shape = ds.tokens?.shape ?? {}
  return (['radius_sm', 'radius_md', 'radius_lg'] as const).filter((k) => shape[k]).map((k) => [k.replace('radius_', ''), shape[k]])
}
