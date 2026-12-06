import type { BadgeTone } from '../../components/ui/Badge'

/**
 * Unified maturity badge tone mapping shared across SolutionTable, GalleryGrid, and SolutionDrawer.
 */
export function maturityTone(maturity: string): BadgeTone {
  switch (maturity.toLowerCase()) {
    case 'mature':
    case 'stable':
    case 'recommended':
      return 'emerald'
    case 'first-support':
      return 'info'
    case 'beta':
    case 'exploratory':
    case 'experimental':
      return 'amber'
    case 'deprecated':
      return 'danger'
    default:
      return 'neutral'
  }
}

export function rightsTone(rights: string): BadgeTone {
  if (rights === 'public' || rights === 'public-eval') return 'emerald'
  if (rights === 'unknown') return 'amber'
  return 'neutral'
}
