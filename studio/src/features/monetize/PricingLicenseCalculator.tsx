import { useMemo, useState } from 'react'
import { Calculator, Check, Copy, Scale } from 'lucide-react'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { host } from '../../host'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useUIStore } from '../../state/ui'

type CurrencyCode = 'USD' | 'EUR' | 'CNY'
type LicenseId = 'MIT' | 'CC-BY-4.0' | 'Commercial Single-Seat' | 'Enterprise'

const CURRENCY_RATE: Record<CurrencyCode, { symbol: string; mult: number }> = {
  USD: { symbol: '$', mult: 1 },
  EUR: { symbol: '€', mult: 0.92 },
  CNY: { symbol: '¥', mult: 7.2 },
}

const LICENSE_TEXT: Record<LicenseId, string> = {
  MIT: `MIT License\n\nCopyright (c) ${new Date().getFullYear()} Weft Creator\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this pack to use, copy, modify, merge, publish, and distribute.`,
  'CC-BY-4.0': `Creative Commons Attribution 4.0 International (CC-BY-4.0)\n\nYou are free to share and adapt this pack for any purpose, even commercially, provided appropriate credit is given.`,
  'Commercial Single-Seat': `Weft Commercial Single-Seat License\n\nGrants 1 (one) individual creator or seat non-exclusive rights to use this pack in unlimited personal and client deliverables. Redistribution as a standalone pack is prohibited.`,
  Enterprise: `Weft Enterprise Team License\n\nGrants organization-wide access across unlimited seats, internal repositories, and commercial deployments with priority support.`,
}

export function PricingLicenseCalculator() {
  const t = useM20ShellAiT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [priceUsd, setPriceUsd] = useState(29)
  const [feePct, setFeePct] = useState(10)
  const [currency, setCurrency] = useState<CurrencyCode>('USD')
  const [license, setLicense] = useState<LicenseId>('MIT')
  const [copied, setCopied] = useState(false)

  const calc = useMemo(() => {
    const rate = CURRENCY_RATE[currency]
    const gross = Math.max(0, priceUsd) * rate.mult
    const clampedFee = Math.max(0, Math.min(90, feePct))
    const netUnit = gross * (1 - clampedFee / 100)
    const net100 = netUnit * 100
    return {
      symbol: rate.symbol,
      netUnit: netUnit.toFixed(2),
      net100: net100.toFixed(0),
    }
  }, [currency, feePct, priceUsd])

  const snippet = LICENSE_TEXT[license]

  const handleCopyLicense = async () => {
    try {
      await host.copyText(snippet)
      setCopied(true)
      pushToast({ tone: 'success', title: t('licenseCopied') })
      setTimeout(() => setCopied(false), 1600)
    } catch {
      pushToast({ tone: 'error', title: t('copyFailed') })
    }
  }

  return (
    <section
      data-testid="pricing-license-calculator"
      className="mt-5 grid grid-cols-1 gap-4 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-4 lg:grid-cols-2"
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
          <Calculator className="h-4 w-4 text-[var(--signal)]" />
          <span>{t('calcTitle')}</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1 text-[11px] text-[var(--ink-2)]">
            <span>{t('calcPriceLabel')} (USD)</span>
            <input
              type="number"
              min={0}
              step={1}
              data-testid="calc-price-input"
              value={priceUsd}
              onChange={(e) => setPriceUsd(Number(e.target.value) || 0)}
              className="h-8 w-full rounded-[var(--radius-control-sm)] border border-[var(--line)] bg-[var(--bg-well)] px-2.5 font-mono text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-[11px] text-[var(--ink-2)]">
            <span>{t('calcFeeLabel')}</span>
            <input
              type="number"
              min={0}
              max={90}
              step={1}
              data-testid="calc-fee-input"
              value={feePct}
              onChange={(e) => setFeePct(Number(e.target.value) || 0)}
              className="h-8 w-full rounded-[var(--radius-control-sm)] border border-[var(--line)] bg-[var(--bg-well)] px-2.5 font-mono text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--ink-2)]">{t('calcCurrencyLabel')}</span>
          <SegmentedPill
            size="xs"
            ariaLabel={t('calcCurrencyLabel')}
            value={currency}
            onChange={(v) => setCurrency(v as CurrencyCode)}
            options={(['USD', 'EUR', 'CNY'] as const).map((code) => ({
              value: code,
              label: code,
              testId: `calc-currency-${code}`,
            }))}
          />
        </div>

        <div className="flex items-baseline justify-between rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {t('calcNetLabel')}
            </div>
            <div
              data-testid="calc-net-unit"
              className="font-mono text-lg font-semibold tabular-nums text-[var(--ink)]"
            >
              {calc.symbol}
              {calc.netUnit}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-[var(--ink-3)]">{t('calcSalesVolume')}</div>
            <div
              data-testid="calc-net-100"
              className="font-mono text-sm font-semibold tabular-nums text-[var(--signal)]"
            >
              {calc.symbol}
              {calc.net100}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
            <Scale className="h-4 w-4 text-[var(--ink-2)]" />
            <span>{t('licenseTitle')}</span>
          </span>
          <button
            type="button"
            data-testid="copy-license-btn"
            onClick={() => void handleCopyLicense()}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--accent)] px-3 text-[11px] font-semibold text-[var(--accent-fg)] cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{t('licenseCopy')}</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <SegmentedPill
            size="xs"
            ariaLabel={t('licenseTitle')}
            value={license}
            onChange={(v) => setLicense(v as LicenseId)}
            options={(['MIT', 'CC-BY-4.0', 'Commercial Single-Seat', 'Enterprise'] as const).map(
              (id) => ({
                value: id,
                label: id,
                testId: `license-preset-${id}`,
              }),
            )}
          />
        </div>

        <pre
          data-testid="license-snippet-preview"
          className="flex-1 whitespace-pre-wrap rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink-2)]"
        >
          {snippet}
        </pre>
      </div>
    </section>
  )
}
