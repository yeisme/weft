import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowUpRight, Layers } from 'lucide-react'
import { formatPromptRepoRef } from '../../api/endpoints/solutions'
import { listLinks, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { SolutionSummaryDTO, TemplateAssetLinkDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { maturityTone, rightsTone } from './badges'

interface GalleryGridProps {
  repoId: string
  items: SolutionSummaryDTO[]
  selectedKey?: string
  loading?: boolean
  onSelect: (sol: SolutionSummaryDTO) => void
  onOpenDesigner: (sol: SolutionSummaryDTO) => void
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

export function GalleryGrid({
  repoId,
  items,
  selectedKey,
  loading = false,
  onSelect,
  onOpenDesigner,
}: GalleryGridProps) {
  const { locale, t } = useI18n()

  const linksQuery = useQuery({
    queryKey: queryKeys.vaultLinks({ repo_id: repoId }),
    queryFn: ({ signal }) => listLinks({ repo_id: repoId }, signal),
    enabled: Boolean(repoId),
  })

  const linksBySolution = useMemo(() => {
    const allLinks = linksQuery.data?.items ?? []
    const map = new Map<string, TemplateAssetLinkDTO[]>()
    for (const sol of items) {
      const k = `${sol.key.repo}/${sol.key.package}/${sol.key.id}`
      map.set(k, matchSolutionLinks(sol, allLinks))
    }
    return map
  }, [items, linksQuery.data?.items])

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-16 text-xs text-[var(--text-muted)]">
        {t('library.loadingGallery')}
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center py-16 text-xs text-[var(--text-muted)]">
        {t('library.noMatches')}
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto p-5">
      <div
        data-testid="library-gallery-grid"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        {items.map((sol) => {
          const rowKey = `${sol.key.repo}/${sol.key.package}/${sol.key.id}`
          const active = rowKey === selectedKey
          const matchedLinks = linksBySolution.get(rowKey) ?? []
          const primaryLink = matchedLinks[0]
          const drifted = primaryLink ? isLinkDrifted(primaryLink, sol.digest) : false

          const enTitle = sol.locales?.en?.title
          const zhTitle = sol.locales?.['zh-CN']?.title
          const title =
            locale === 'zh-CN'
              ? zhTitle || enTitle || sol.key.id
              : enTitle || zhTitle || sol.key.id
          const subTitle =
            locale === 'zh-CN'
              ? enTitle && enTitle !== title
                ? enTitle
                : undefined
              : zhTitle && zhTitle !== title
                ? zhTitle
                : undefined
          const summary =
            locale === 'zh-CN'
              ? sol.locales?.['zh-CN']?.summary || sol.locales?.en?.summary || ''
              : sol.locales?.en?.summary || sol.locales?.['zh-CN']?.summary || ''

          return (
            <article
              key={rowKey}
              data-testid={`gallery-card-${sol.key.id}`}
              onClick={() => onSelect(sol)}
              onDoubleClick={() => onOpenDesigner(sol)}
              className={`group weft-elevation flex flex-col overflow-hidden rounded-xl border transition-all duration-150 cursor-pointer ${
                active
                  ? 'border-[var(--info)] bg-[var(--bg-elevated)] ring-1 ring-[var(--info)]/50'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/65'
              }`}
            >
              {/* Visual Cover ONLY when backed by a real Vault template_asset_link (ZERO fake covers!) */}
              {primaryLink ? (
                <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--border-hairline)] weft-checkerboard">
                  <img
                    src={resolveAssetMediaUrl(primaryLink.asset_id, 'thumb256')}
                    alt={title}
                    loading="lazy"
                    className="h-full w-full object-contain p-2 transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1">
                    <Badge tone="neutral" className="backdrop-blur-md">
                      {primaryLink.purpose}
                    </Badge>
                    {drifted && (
                      <Badge
                        tone="amber"
                        title="Linked asset pinned_template_digest differs from current template digest"
                        className="backdrop-blur-md"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {t('library.drifted')}
                      </Badge>
                    )}
                  </div>
                  {matchedLinks.length > 1 && (
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)] backdrop-blur-sm">
                      {t('library.linkedMore', { count: matchedLinks.length - 1 })}
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--surface-highlight)] px-3.5 py-2.5">
                  <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-[var(--text-muted)]">
                    {sol.category}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    v{sol.version}
                  </span>
                </div>
              )}

              <div className="flex flex-1 flex-col justify-between gap-3 p-3.5 text-xs">
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="line-clamp-1 text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
                        {title}
                      </h3>
                      {subTitle && (
                        <div className="line-clamp-1 text-[11px] text-[var(--text-muted)]">
                          {subTitle}
                        </div>
                      )}
                    </div>
                    <Badge tone={maturityTone(sol.maturity)} className="shrink-0">
                      {sol.maturity}
                    </Badge>
                  </div>
                  <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                    {sol.key.package}/{sol.key.id} · v{sol.version}
                  </div>
                  {summary && (
                    <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {summary}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5">
                  <div className="flex items-center gap-1.5">
                    <Badge tone={sol.role_count > 1 ? 'info' : 'neutral'}>
                      <Layers className="h-3 w-3" />
                      {sol.role_count}{' '}
                      {sol.role_count === 1 ? t('library.roleSingular') : t('library.rolePlural')}
                    </Badge>
                    <Badge tone={rightsTone(sol.rights)}>{sol.rights}</Badge>
                  </div>

                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpenDesigner(sol)
                    }}
                  >
                    {t('library.open')}
                    <ArrowUpRight className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
