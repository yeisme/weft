import { useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import type { AssetStage, CreatorInsightsResponse } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { FunnelSvg } from './SvgCharts'

type Funnel = CreatorInsightsResponse['funnel']

interface InsightsFunnelSectionProps {
  funnel: Funnel
}

export function InsightsFunnelSection({ funnel }: InsightsFunnelSectionProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const navigate = useNavigate()

  const stats: Array<[string, string]> = [
    [t('insights.activeProjects'), String(funnel.active_projects)],
    [t('insights.realizedProjects'), String(funnel.realized_projects)],
    [t('insights.monetizedPacks'), String(funnel.monetized_packs)],
    [t('monetize.totalExports'), ct('charts.exportsShort', { count: funnel.total_exports })],
  ]

  return (
    <section className="@container space-y-4 border-t border-[var(--line)] pt-6">
      <h2 className="text-xs font-semibold tracking-tight text-[var(--ink-2)]">
        {ct('insights.sectionFunnel')}
      </h2>

      <FunnelSvg
        stages={funnel.stages.map((s) => ({
          ...s,
          label: t(`stage.${s.stage}` as const),
        }))}
        onSelectStage={(stage: AssetStage) => navigate(buildLibraryUrl({ q: `stage:${stage}` }))}
      />

      <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <div className="grid grid-cols-2 gap-3">
          {stats.map(([label, val]) => (
            <div
              key={label}
              className="at-paper insights-chart-animate weft-card rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
            >
              <div className="text-[11px] font-medium text-[var(--ink-2)]">{label}</div>
              <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-[var(--ink)]">
                {val}
              </div>
            </div>
          ))}
        </div>

        <div className="at-paper weft-card overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
          <div className="border-b border-[var(--line)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]">
            {t('insights.nextActions')}
          </div>
          <div className="divide-y divide-[var(--line)]">
            {funnel.next_actions.length === 0 ? (
              <EmptyState variant="inline" title={t('common.none')} />
            ) : (
              funnel.next_actions.slice(0, 6).map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => navigate(buildLibraryUrl({ q: act.query }))}
                  className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="truncate text-[var(--ink)]">{act.title}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums text-[var(--signal)]">
                    {act.count}
                    <ArrowRight className="h-3 w-3" />
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
