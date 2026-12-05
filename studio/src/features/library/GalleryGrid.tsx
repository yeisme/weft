import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ExternalLink, Layers } from 'lucide-react'
import { formatPromptRepoRef } from '../../api/endpoints/solutions'
import { listLinks, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { SolutionSummaryDTO, TemplateAssetLinkDTO } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { queryKeys } from '../../state/queryClient'

interface GalleryGridProps {
  repoId: string
  items: SolutionSummaryDTO[]
  selectedKey?: string
  loading?: boolean
  onSelect: (sol: SolutionSummaryDTO) => void
  onOpenDesigner: (sol: SolutionSummaryDTO) => void
}

function maturityTone(maturity: string): BadgeTone {
  switch (maturity) {
    case 'mature':
      return 'emerald'
    case 'first-support':
      return 'info'
    case 'beta':
    case 'exploratory':
      return 'amber'
    default:
      return 'neutral'
  }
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
        Loading solution gallery…
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center py-16 text-xs text-[var(--text-muted)]">
        No solutions match the active filters.
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div
        data-testid="library-gallery-grid"
        className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        {items.map((sol) => {
          const rowKey = `${sol.key.repo}/${sol.key.package}/${sol.key.id}`
          const active = rowKey === selectedKey
          const matchedLinks = linksBySolution.get(rowKey) ?? []
          const primaryLink = matchedLinks[0]
          const drifted = primaryLink ? isLinkDrifted(primaryLink, sol.digest) : false
          const title = sol.locales?.en?.title || sol.locales?.['zh-CN']?.title || sol.key.id
          const summary = sol.locales?.en?.summary || sol.locales?.['zh-CN']?.summary || ''

          return (
            <article
              key={rowKey}
              data-testid={`gallery-card-${sol.key.id}`}
              onClick={() => onSelect(sol)}
              className={`group flex flex-col overflow-hidden rounded-xl border transition-all cursor-pointer ${
                active
                  ? 'border-[var(--info)] bg-[var(--bg-elevated)] ring-1 ring-[var(--info)]/50'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]'
              }`}
            >
              {/* Visual Cover ONLY when backed by a real Vault template_asset_link (zero fake covers!) */}
              {primaryLink ? (
                <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--border-hairline)] weft-checkerboard">
                  <img
                    src={resolveAssetMediaUrl(primaryLink.asset_id, 'thumb256')}
                    alt={title}
                    loading="lazy"
                    className="h-full w-full object-contain p-2 transition-transform duration-150 group-hover:scale-[1.02]"
                  />
                  <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                    <Badge tone="neutral" className="backdrop-blur-sm">
                      {primaryLink.purpose}
                    </Badge>
                    {drifted && (
                      <Badge
                        tone="amber"
                        title="Linked asset pinned_template_digest differs from current template digest"
                        className="backdrop-blur-sm"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        Drifted
                      </Badge>
                    )}
                  </div>
                  {matchedLinks.length > 1 && (
                    <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)]">
                      +{matchedLinks.length - 1} linked
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    {sol.category}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    v{sol.version}
                  </span>
                </div>
              )}

              <div className="flex flex-1 flex-col justify-between gap-3 p-3.5 text-xs">
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="line-clamp-1 font-semibold text-[var(--text-primary)]">
                      {title}
                    </h3>
                    <Badge tone={maturityTone(sol.maturity)}>{sol.maturity}</Badge>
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
                    <Badge tone="neutral">
                      <Layers className="h-3 w-3" />
                      {sol.role_count} {sol.role_count === 1 ? 'role' : 'roles'}
                    </Badge>
                    <Badge tone="neutral">{sol.rights}</Badge>
                  </div>

                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpenDesigner(sol)
                    }}
                  >
                    <ExternalLink className="h-3 w-3" />
                    Open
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
