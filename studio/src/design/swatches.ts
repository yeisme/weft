export interface PaperSwatch {
  id: string
  hex: string
  zh: string
  en: string
}

/**
 * Twelve verified paper identity swatches (design system §2.7).
 * Theme-independent non-text UI colors clearing >= 3:1 across all 15 canvas/surface/elevated
 * surfaces with pairwise OKLab distance >= 0.090.
 */
export const PAPER_SWATCHES: readonly PaperSwatch[] = [
  { id: 'terracotta', hex: '#ab5a4a', zh: '陶土', en: 'Terracotta' },
  { id: 'ochre', hex: '#bc7c40', zh: '赭石', en: 'Ochre' },
  { id: 'mustard', hex: '#8c7210', zh: '芥黄', en: 'Mustard' },
  { id: 'moss', hex: '#819648', zh: '苔绿', en: 'Moss' },
  { id: 'sage', hex: '#3a8753', zh: '鼠尾草', en: 'Sage' },
  { id: 'teal', hex: '#1c9f8f', zh: '松石', en: 'Teal' },
  { id: 'lake', hex: '#098395', zh: '湖蓝', en: 'Lake' },
  { id: 'mist', hex: '#4894c9', zh: '雾蓝', en: 'Mist' },
  { id: 'azurite', hex: '#5e6fb5', zh: '石青', en: 'Azurite' },
  { id: 'wisteria', hex: '#997bc4', zh: '藤紫', en: 'Wisteria' },
  { id: 'plum', hex: '#9a5b91', zh: '梅灰', en: 'Plum' },
  { id: 'rouge', hex: '#c36e87', zh: '胭脂', en: 'Rouge' },
] as const

export const PAPER_SWATCH_HEXES: readonly string[] = PAPER_SWATCHES.map((s) => s.hex)

export const DEFAULT_SWATCH_HEX = PAPER_SWATCHES[8].hex // Azurite #5e6fb5

export function findPaperSwatch(hex: string | null | undefined): PaperSwatch | undefined {
  if (!hex) return undefined
  const normalized = hex.trim().toLowerCase()
  return PAPER_SWATCHES.find((s) => s.hex.toLowerCase() === normalized)
}

export function getSwatchLabel(hex: string, locale: 'zh-CN' | 'en'): string {
  const match = findPaperSwatch(hex)
  if (!match) return hex
  return locale === 'zh-CN' ? match.zh : match.en
}
