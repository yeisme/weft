import { Copy, Download, ExternalLink, Eye, Layers } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { CreatorProjectDTO, LicenseTier } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import {
  buildTierSummaryLine,
  formatMoney,
  licensePatchForTab,
  projectItemCount,
  resolveCommercialTab,
  type CommercialLicenseTab,
} from './monetizeCopy'

interface PackProductCardProps {
  project: CreatorProjectDTO
  readOnly: boolean
  exporting: boolean
  onPreviewStorefront: () => void
  onExportPack: () => void
  onCopyListing: () => void
  onOpenBuild: () => void
  onUpdatePricing: (patch: { license_tier?: LicenseTier; price_cents?: number }) => Promise<void>
}

const LICENSE_TABS: ReadonlyArray<{
  id: CommercialLicenseTab
  labelKey:
    | 'monetize.licensePaid'
    | 'monetize.licenseCommercial'
    | 'monetize.licenseTeam'
    | 'monetize.licenseMit'
}> = [
  { id: 'personal', labelKey: 'monetize.licensePaid' },
  { id: 'commercial', labelKey: 'monetize.licenseCommercial' },
  { id: 'team', labelKey: 'monetize.licenseTeam' },
  { id: 'mit', labelKey: 'monetize.licenseMit' },
]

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
  const { t } = useI18n()
  const activeTab = resolveCommercialTab(project)
  const itemCount = projectItemCount(project)
  const isFree = project.license_tier === 'free' || project.price_cents === 0
  const coverSrc =
    project.cover_url ||
    (project.cover_asset_id ? resolveAssetMediaUrl(project.cover_asset_id, 'preview1024') : '')

  return (
    <article
      data-testid={`monetize-row-${project.id}`}
      className="weft-card flex flex-col overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] transition-colors hover:border-[var(--line-strong)]"
    >
      {/* Top Specimen / Cover Header */}
      {coverSrc ? (
        <div className="relative h-28 w-full overflow-hidden border-b border-[var(--line)] bg-[var(--bg-rail)]">
          <img
            src={coverSrc}
            alt={project.title}
            loading="lazy"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-3.5 py-2 text-[10px] font-mono text-white">
            <span className="truncate">{project.slug}.weftpack</span>
            <span className="rounded-[4px] bg-black/55 px-1.5 py-0.5 uppercase">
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
              <span className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-2)]">
                {t(`stage.${project.stage}` as const)}
              </span>
            </div>
          </div>
          <div className="flex items-end justify-between gap-3">
            <span className="truncate font-mono text-[20px] font-semibold tracking-tight text-[var(--ink)]/15 select-none">
              {project.slug.toUpperCase()}
            </span>
            <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              PORTABLE ARCHIVE
            </span>
          </div>
        </div>
      )}

      {/* Title, Summary & Prominent Price */}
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
                {isFree ? 'Free' : formatMoney(project.price_cents, project.currency)}
              </div>
              <div className="font-mono text-[10px] uppercase text-[var(--ink-3)]">
                {activeTab === 'mit'
                  ? 'MIT'
                  : activeTab === 'private'
                    ? t('monetize.licensePrivate')
                    : project.currency || 'USD'}
              </div>
            </div>
          </div>

          {(project.tags ?? []).length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1">
              {(project.tags ?? []).slice(0, 4).map((tag) => (
                <span
                  key={tag}
                  className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-2)]"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Clean License & Pricing Bar (Personal / Commercial / Team / MIT) */}
        <div className="mt-4 space-y-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label={`License for ${project.title}`}
              className="inline-flex items-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-0.5 text-[11px]"
            >
              {LICENSE_TABS.map((tab) => {
                const selected = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={selected}
                    data-testid={`license-${tab.id}-${project.id}`}
                    onClick={() =>
                      void onUpdatePricing(licensePatchForTab(tab.id, project.price_cents))
                    }
                    className={`rounded-[4px] px-2 py-0.5 font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {t(tab.labelKey)}
                  </button>
                )
              })}
            </div>

            <div className="flex items-center gap-1">
              <span className="font-mono text-[11px] text-[var(--ink-3)]">
                {project.currency === 'CNY' ? '¥' : '$'}
              </span>
              <input
                key={`${project.id}-${project.price_cents}`}
                type="number"
                min={0}
                step={1}
                disabled={readOnly}
                defaultValue={Math.round(project.price_cents / 100)}
                aria-label={`Price USD for ${project.title}`}
                onBlur={(e) => {
                  const nextCents = Math.max(0, Math.round((Number(e.target.value) || 0) * 100))
                  if (nextCents !== project.price_cents) {
                    void onUpdatePricing({
                      price_cents: nextCents,
                      license_tier:
                        nextCents === 0
                          ? 'free'
                          : project.license_tier === 'free'
                            ? 'paid'
                            : project.license_tier,
                    })
                  }
                }}
                className="h-6 w-16 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 font-mono text-[11px] tabular-nums text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
            <span className="truncate">{buildTierSummaryLine(project)}</span>
            <span className="flex shrink-0 items-center gap-2.5">
              <span>{t('monetize.totalExports')}: {project.export_count}</span>
              <span>{t('monetize.sales')}: {project.sales_count}</span>
              <span className="font-medium text-[var(--star)]">
                {formatMoney(project.revenue_cents, project.currency)}
              </span>
            </span>
          </div>
        </div>

        {/* Commercial Actions Row */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--line)] pt-3">
          <Button
            size="xs"
            variant="primary"
            data-testid={`monetize-preview-${project.id}`}
            onClick={onPreviewStorefront}
          >
            <Eye className="h-3 w-3" />
            <span>{t('monetize.storefrontPreview')}</span>
          </Button>
          <Button
            size="xs"
            variant="secondary"
            disabled={exporting}
            onClick={onExportPack}
          >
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
