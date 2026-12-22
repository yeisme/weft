import type { DesignSystemDTO } from '../../api/endpoints/prototypes'

/**
 * A small W3C DTCG token file for the "Fill sample" button. Group and leaf names follow what the
 * importer maps (`color.*` → colours, `typography.*`, `shape.*`, `spacing.*`), and one alias shows
 * `{group.token}` resolution.
 */
export const DTCG_SAMPLE = {
  color: {
    bg: { $type: 'color', $value: '#F6F2EA', $description: 'Linen paper ground' },
    surface: { $type: 'color', $value: '#FFFDF8' },
    ink: { $type: 'color', $value: '#231F1B', $description: 'Espresso ink' },
    'ink-muted': { $type: 'color', $value: '#6B6157' },
    primary: { $type: 'color', $value: '#B55233', $description: 'Terracotta accent' },
    'primary-fg': { $type: 'color', $value: '#FFFFFF' },
    line: { $type: 'color', $value: '#E4DCCD' },
    focus: { $type: 'color', $value: '{color.primary}' },
  },
  typography: {
    body_font: { $type: 'fontFamily', $value: '"Inter", system-ui, sans-serif' },
    display_font: { $type: 'fontFamily', $value: '"Iowan Old Style", Georgia, serif' },
  },
  shape: {
    radius_sm: { $type: 'dimension', $value: '8px' },
    radius_md: { $type: 'dimension', $value: '14px' },
  },
}

export const DTCG_SAMPLE_TEXT = JSON.stringify(DTCG_SAMPLE, null, 2)

export type JsonDraft = { ok: true; value: unknown } | { ok: false }

export function parseJsonDraft(text: string): JsonDraft {
  if (!text.trim()) return { ok: false }
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

const SWATCH_ORDER = ['bg', 'surface', 'ink', 'ink_muted', 'primary', 'primary_fg', 'line', 'accent']

/** The created system's colours, semantic keys first, as `{ key, hex }` for the swatch strip. */
export function designSystemSwatches(ds: Pick<DesignSystemDTO, 'tokens'>, limit = 10): Array<{ key: string; hex: string }> {
  const colors = ds.tokens?.colors ?? {}
  const keys = [...SWATCH_ORDER.filter((k) => colors[k]), ...Object.keys(colors).filter((k) => !SWATCH_ORDER.includes(k)).sort()]
  return keys
    .map((key) => ({ key, hex: colors[key] }))
    .filter((s) => typeof s.hex === 'string' && s.hex.trim() !== '')
    .slice(0, limit)
}
