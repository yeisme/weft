import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Layers,
  ShieldCheck,
} from 'lucide-react'
import { getProjectPackAudit, type ShowcaseLocale } from '../../api/endpoints/projects'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CreatorProjectDTO, UpdateProjectRequest } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { formatMoney, projectItemCount, resolveCommercialTab } from './monetizeCopy'
import { PackPricingBar } from './PackPricingBar'

interface PackProductCardProps {
  project: CreatorProjectDTO
  readOnly: boolean
  exporting: boolean
  onPreviewStorefront: (locale: ShowcaseLocale) => void
  onExportPack: () => void
  onCopyListing: () => void
  onOpenBuild: () => void
  onUpdatePricing: (patch: UpdateProjectRequest, toastMessage?: string) => Promise<void>
}

function formatBytesCompact(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export function PackProductCard({
  project,
  readOnly,
  exporting,
  onPreviewStorefront,
  onExportPack,
  onCopyListing,
  onOpenBuild,
  onUpdatePricing,
}: PackProductCardProps) {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const [storefrontLocale, setStorefrontLocale] = useState<ShowcaseLocale>(
    locale === 'zh-CN' ? 'bilingual' : 'en',
  )

  const activeTab = resolveCommercialTab(project)
  const itemCount = projectItemCount(project)
  const isFree = project.license_tier === 'free' || project.price_cents === 0
  const cur = project.currency || 'USD'
  const coverSrc =
    project.cover_url ||
    (project.cover_asset_id ? resolveAssetMediaUrl(project.cover_asset_id, 'preview1024') : '')

  const auditQuery = useQuery({
    queryKey: queryKeys.projectPackAudit(project.id),
    queryFn: ({ signal }) => getProjectPackAudit(project.id, signal),
    staleTime: 30_000,
    retry: false,
  })
  const audit = auditQuery.data

  const localeOptions = [
    { value: 'zh-CN', label: ct('storefront.localeZh') },
    { value: 'en', label: ct('storefront.localeEn') },
    { value: 'bilingual', label: ct('storefront.localeBilingual') },
  ]

  return (
    <article
      data-testid={`monetize-row-${project.id}`}
      className="weft-card flex flex-col overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] transition-colors hover:border-[var(--line-strong)]"
    >
      {/* Top Specimen / Cover Header */}
      {coverSrc ? (
        <div className="relative h-28 w-full overflow-hidden border-b border-[var(--line)] bg-[var(--bg-rail)]">
          <img src={coverSrc} alt={project.title} loading="lazy" className="h-full w-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-3.5 py-2 text-[10px] font-mono text-white">
            <span className="truncate">{project.slug}.weftpack</span>
            <span className="rounded-[4px] bg-black/55 px-1.5 py-0.5 font-sans">
              {t(`stage.${project.stage}` as const)}
            </span>
          </div>
        </div>
      ) : (
        <div className="relative flex h-28 flex-col justify-between overflow-hidden border-b border-[var(--line)] bg-[var(--bg-rail)]/80 px-4 py-3">
          <div className="flex items-center justify-between text-[10px]">
            <span className="truncate font-mono text-[var(--ink-2)]">{project.slug}.weftpack</span>
            <div className="flex items-center gap-2">
              {itemCount > 0 && (
                <span className="inline-flex items-center gap-1 font-mono text-[var(--ink-3)]">
                  <Layers className="h-3 w-3" />
                  {t('monetize.includedItems', { count: itemCount })}
                </span>
              )}
              <span className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]">
                {t(`stage.${project.stage}` as const)}
              </span>
            </div>
          </div>
          <div className="flex items-end justify-between gap-3">
            <span className="truncate font-mono text-[20px] font-semibold tracking-tight text-[var(--ink)]/15 select-none">
              {project.slug.toUpperCase()}
            </span>
            <span className="shrink-0 text-[10px] tracking-wider text-[var(--ink-3)]">
              {ct('monetize.portableArchive')}
            </span>
          </div>
        </div>
      )}

      {/* Title, Summary, Tags, Audit & Commercial Controls */}
      <div className="flex flex-1 flex-col justify-between p-4">
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-[14px] font-semibold tracking-tight text-[var(--ink)]">
                {project.title}
              </h2>
              {project.summary && (
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--ink-2)]">
                  {project.summary}
                </p>
              )}
            </div>
            <div className="shrink-0 text-right">
              <div className="font-mono text-base font-semibold tabular-nums text-[var(--ink)]">
                {isFree ? ct('monetize.freeLabel') : formatMoney(project.price_cents, cur)}
              </div>
              <div className="font-mono text-[10px] uppercase text-[var(--ink-3)]">
                {activeTab === 'mit' ? 'MIT' : activeTab === 'private' ? t('monetize.licensePrivate') : cur}
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {(project.tags ?? []).slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-2)]"
              >
                #{tag}
              </span>
            ))}
            {audit && (
              <span
                data-testid={`pack-audit-badge-${project.id}`}
                className={`ml-auto inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  audit.ready_to_ship
                    ? 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ok)]'
                    : 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
                }`}
              >
                {audit.ready_to_ship ? (
                  <ShieldCheck className="h-3 w-3 shrink-0" />
                ) : (
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                )}
                <span>
                  {audit.eligible_count > 0
                    ? t('monetize.auditReady', {
                        count: audit.eligible_count,
                        size: formatBytesCompact(audit.total_bytes),
                      })
                    : t('monetize.auditNeedsAssets')}
                </span>
                {audit.skipped_private_count > 0 && (
                  <span className="text-[var(--ink-3)]">
                    · {t('monetize.auditExcluded', { count: audit.skipped_private_count })}
                  </span>
                )}
              </span>
            )}
          </div>
        </div>

        <PackPricingBar project={project} readOnly={readOnly} onUpdatePricing={onUpdatePricing} />

        {/* Commercial Actions Row */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--line)] pt-3">
          <CustomSelect
            value={storefrontLocale}
            onChange={(val) => setStorefrontLocale(val as ShowcaseLocale)}
            options={localeOptions}
            variant="compact"
            leadingIcon={<Globe className="h-3 w-3" />}
            ariaLabel={ct('storefront.localeLabel')}
            dataTestId={`pack-storefront-locale-${project.id}`}
            className="w-24"
          />
          <Button
            size="xs"
            variant="primary"
            data-testid={`monetize-preview-${project.id}`}
            onClick={() => onPreviewStorefront(storefrontLocale)}
          >
            <Eye className="h-3 w-3" />
            <span>{t('monetize.storefrontPreview')}</span>
          </Button>
          <Button size="xs" variant="secondary" disabled={exporting} onClick={onExportPack}>
            <Download className="h-3 w-3" />
            <span>{t('monetize.exportPack')}</span>
          </Button>
          <Button size="xs" variant="secondary" onClick={onCopyListing}>
            <Copy className="h-3 w-3" />
            <span>{t('monetize.copyListingMd')}</span>
          </Button>
          <Button
            size="xs"
            variant="ghost"
            title={t('monetize.openInBuild')}
            aria-label={t('monetize.openInBuild')}
            onClick={onOpenBuild}
            className="ml-auto"
          >
            <ExternalLink className="h-3 w-3" />
          </Button>
        </div>
      </div>
    </article>
  )
}
