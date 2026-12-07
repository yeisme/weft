import { formatPromptRepoRef } from '../../api/endpoints/solutions'
import type {
  EvidenceSummaryItemDTO,
  SolutionDetailDTO,
  SolutionSummaryDTO,
  TemplateAssetLinkDTO,
} from '../../api/types.gen'
import type { TranslationKey } from '../../i18n'

const CATEGORY_KEY_MAP: Record<string, TranslationKey> = {
  image: 'library.catImage',
  video: 'library.catVideo',
  writing: 'library.catWriting',
  '3d': 'library.cat3d',
  audio: 'library.catAudio',
  design: 'library.catDesign',
  engineering: 'library.catEngineering',
  general: 'library.catGeneral',
  product: 'library.catProduct',
  research: 'library.catResearch',
  marketing: 'library.catMarketing',
  office: 'library.catOffice',
  agent: 'library.catAgent',
  learning: 'library.catLearning',
}

export function getCategoryLabel(
  category: string,
  t: (key: TranslationKey) => string,
): string {
  const mapped = CATEGORY_KEY_MAP[category]
  return mapped ? t(mapped) : category
}

export function isLinkDrifted(
  link: Pick<TemplateAssetLinkDTO, 'template_drifted' | 'pinned_template_digest'>,
  currentDigest?: string,
): boolean {
  if (link.template_drifted) return true
  if (link.pinned_template_digest && currentDigest) {
    return link.pinned_template_digest !== currentDigest
  }
  return false
}

export function matchSolutionLinks(
  sol: SolutionSummaryDTO,
  allLinks: readonly TemplateAssetLinkDTO[],
): TemplateAssetLinkDTO[] {
  const versionedRef = formatPromptRepoRef({
    repo: sol.key.repo,
    pkg: sol.key.package,
    id: sol.key.id,
    version: sol.version,
  })
  const unversionedPrefix = `promptrepo://${sol.key.repo}/${sol.key.package}/${sol.key.id}`

  return allLinks
    .filter((link) => {
      if (link.purpose !== 'cover' && link.purpose !== 'example') return false
      const baseRef = link.solution_ref.split('?')[0]
      return (
        baseRef === versionedRef ||
        baseRef === unversionedPrefix ||
        baseRef.startsWith(`${unversionedPrefix}@`)
      )
    })
    .sort((a, b) => {
      if (a.purpose === 'cover' && b.purpose !== 'cover') return -1
      if (b.purpose === 'cover' && a.purpose !== 'cover') return 1
      return a.created_at.localeCompare(b.created_at)
    })
}

export function matchEvidenceSummary(
  sol: SolutionSummaryDTO,
  summaries: readonly EvidenceSummaryItemDTO[],
): EvidenceSummaryItemDTO | undefined {
  const versionedRef = formatPromptRepoRef({
    repo: sol.key.repo,
    pkg: sol.key.package,
    id: sol.key.id,
    version: sol.version,
  })
  const unversionedPrefix = `promptrepo://${sol.key.repo}/${sol.key.package}/${sol.key.id}`
  return summaries.find((item) => {
    const baseRef = item.solution_ref.split('?')[0]
    return (
      baseRef === versionedRef ||
      baseRef === unversionedPrefix ||
      baseRef.startsWith(`${unversionedPrefix}@`)
    )
  })
}

export function solutionDetailToSummary(detail: SolutionDetailDTO): SolutionSummaryDTO {
  return {
    key: detail.key,
    version: detail.version,
    digest: detail.digest,
    category: detail.category,
    maturity: detail.maturity,
    rights: detail.rights,
    tags: detail.tags,
    capabilities: detail.capabilities,
    locales: detail.locales,
    role_count: detail.roles.length,
    revision: detail.revision,
  }
}
