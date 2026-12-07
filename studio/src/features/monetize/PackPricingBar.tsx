import { useState } from 'react'
import { ExternalLink, Link2, Plus } from 'lucide-react'
import type { CreatorProjectDTO, UpdateProjectRequest } from '../../api/types.gen'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import {
  buildTierSummaryLine,
  currencySymbol,
  formatMoney,
  isValidHttpsUrl,
  licensePatchForTab,
  resolveCommercialTab,
  type CommercialLicenseTab,
} from './monetizeCopy'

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

const CURRENCY_OPTIONS = [
  { value: 'USD', label: 'USD' },
  { value: 'CNY', label: 'CNY' },
  { value: 'EUR', label: 'EUR' },
]

interface PackPricingBarProps {
  project: CreatorProjectDTO
  readOnly: boolean
  onUpdatePricing: (patch: UpdateProjectRequest, toastMessage?: string) => Promise<void>
}

export function PackPricingBar({ project, readOnly, onUpdatePricing }: PackPricingBarProps) {
  const { t } = useI18n()
  const activeTab = resolveCommercialTab(project)
  const cur = project.currency || 'USD'

  const [urlDraft, setUrlDraft] = useState<{ base: string; value: string }>({
    base: project.showcase_url ?? '',
    value: project.showcase_url ?? '',
  })
  const checkoutUrl =
    urlDraft.base === (project.showcase_url ?? '') ? urlDraft.value : (project.showcase_url ?? '')
  const urlValid = isValidHttpsUrl(checkoutUrl)

  const commitCheckoutUrl = () => {
    const trimmed = checkoutUrl.trim()
    if (!isValidHttpsUrl(trimmed)) return
    if (trimmed !== (project.showcase_url ?? '')) {
      void onUpdatePricing({ showcase_url: trimmed })
    }
  }

  const handleRecordSale = () => {
    const unit = Math.max(0, project.price_cents || 0)
    void onUpdatePricing(
      {
        sales_count: (project.sales_count || 0) + 1,
        revenue_cents: (project.revenue_cents || 0) + unit,
      },
      t('monetize.saleRecordedToast', { amount: formatMoney(unit, cur) }),
    )
  }

  return (
    <div className="mt-3.5 space-y-2 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5">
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

        <div className="flex items-center gap-1.5">
          <CustomSelect
            value={cur}
            disabled={readOnly}
            ariaLabel={t('monetize.currencyLabel')}
            onChange={(nextCur) => {
              if (nextCur !== cur) void onUpdatePricing({ currency: nextCur })
            }}
            options={CURRENCY_OPTIONS}
            className="w-[68px]"
          />
          <div className="flex items-center gap-1">
            <span className="font-mono text-[11px] text-[var(--ink-3)]">
              {currencySymbol(cur)}
            </span>
            <input
              key={`${project.id}-${project.price_cents}`}
              type="number"
              min={0}
              step={1}
              disabled={readOnly}
              defaultValue={Math.round(project.price_cents / 100)}
              aria-label={`Price for ${project.title}`}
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
              className="h-7 w-16 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 font-mono text-[11px] tabular-nums text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* External Checkout / Buy URL (Gumroad / Lemon Squeezy / Polar / Stripe) */}
      <div className="flex items-center gap-1.5">
        <div
          className={`flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-[5px] border bg-[var(--bg-surface)] px-2 ${
            urlValid ? 'border-[var(--line)] focus-within:border-[var(--line-strong)]' : 'border-[var(--danger)]'
          }`}
        >
          <Link2 className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
          <input
            type="url"
            disabled={readOnly}
            value={checkoutUrl}
            data-testid={`checkout-url-${project.id}`}
            aria-label={t('monetize.checkoutUrl')}
            placeholder={t('monetize.checkoutUrlPlaceholder')}
            onChange={(e) =>
              setUrlDraft({ base: project.showcase_url ?? '', value: e.target.value })
            }
            onBlur={commitCheckoutUrl}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitCheckoutUrl()
                e.currentTarget.blur()
              }
            }}
            className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
        </div>
        {project.showcase_url && isValidHttpsUrl(project.showcase_url) && (
          <a
            href={project.showcase_url}
            target="_blank"
            rel="noopener noreferrer"
            title={t('monetize.checkoutUrl')}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
      {!urlValid && (
        <div className="text-[10px] text-[var(--danger)]">{t('monetize.checkoutUrlInvalid')}</div>
      )}

      {/* Tier Summary + Sales / Revenue Logger */}
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
        <span className="truncate">{buildTierSummaryLine(project)}</span>
        <span className="flex shrink-0 items-center gap-2">
          <span>
            {t('monetize.totalExports')}: {project.export_count}
          </span>
          <span>
            {t('monetize.sales')}: {project.sales_count}
          </span>
          <span className="font-medium text-[var(--star)]">
            {formatMoney(project.revenue_cents, cur)}
          </span>
          {!readOnly && (
            <button
              type="button"
              data-testid={`record-sale-${project.id}`}
              onClick={handleRecordSale}
              className="inline-flex items-center gap-0.5 rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-sans text-[10px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="h-2.5 w-2.5" />
              <span>{t('monetize.recordSale').replace(/^\+/, '')}</span>
            </button>
          )}
        </span>
      </div>
    </div>
  )
}
