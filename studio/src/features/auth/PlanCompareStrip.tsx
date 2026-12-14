import { Check } from 'lucide-react'
import { useAuthT } from '../../i18n/m16AuthCopy'

export function PlanCompareStrip() {
  const t = useAuthT()
  return (
    <div role="group" className="grid gap-2 sm:grid-cols-2" aria-label="Plan comparison">
      <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] p-3">
        <div className="flex items-center gap-2 text-xs font-semibold"><Check className="h-3.5 w-3.5 text-[var(--ok)]" />{t('comparisonFree')}</div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-2)]">{t('comparisonFreeDetail')}</p>
      </div>
      <div className="rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-2 text-xs font-semibold"><Check className="h-3.5 w-3.5 text-[var(--star)]" />{t('comparisonPro')}</div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-2)]">{t('comparisonProDetail')}</p>
      </div>
    </div>
  )
}
