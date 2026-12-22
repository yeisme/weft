import { RotateCcw } from 'lucide-react'
import type { ChangeLogItemDTO, CreatorInsightsResponse } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'

interface InsightsTelemetrySectionProps {
  telemetry: CreatorInsightsResponse['telemetry']
  changes: ChangeLogItemDTO[]
  readOnly: boolean
  onUndo: (changeId: string) => void
}

export function InsightsTelemetrySection({
  telemetry: tel,
  changes,
  readOnly,
  onUndo,
}: InsightsTelemetrySectionProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()

  return (
    <section className="@container space-y-4 border-t border-[var(--line)] pt-6">
      <h2 className="text-xs font-semibold tracking-tight text-[var(--ink-2)]">
        {ct('insights.sectionTelemetry')}
      </h2>

      <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
        {[
          [t('insights.mcpCalls'), String(tel.total_mcp_calls)],
          [t('insights.skillRuns'), String(tel.total_skill_runs)],
          [t('insights.adoptionRate'), `${tel.adoption_pct}%`],
          [t('insights.avgLatency'), `${tel.avg_latency_ms}ms`],
        ].map(([label, val]) => (
          <div
            key={label}
            className="insights-ledger at-paper weft-card rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5"
          >
            <div className="text-[11px] font-medium text-[var(--ink-2)]">{label}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
              {val}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <div className="insights-ledger at-paper weft-card overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
          <div className="border-b border-[var(--line)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]">
            {t('insights.topTools')}
          </div>
          {tel.top_tools.length === 0 ? (
            <div className="p-4 text-xs text-[var(--ink-3)]">{t('insights.noActivity')}</div>
          ) : (
            <div className="divide-y divide-[var(--line)] text-xs">
              {tel.top_tools.map((tool) => (
                <div key={tool.name} className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <span className="truncate font-mono text-[11px] text-[var(--ink)]">
                    {tool.name}
                  </span>
                  <div className="flex shrink-0 items-center gap-3 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                    <span>{tool.calls}×</span>
                    <span>{tool.avg_ms}ms</span>
                    {tool.error_count > 0 && (
                      <span className="text-[var(--danger)]">
                        {ct('charts.errorsShort', { count: tool.error_count })}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="insights-ledger at-paper weft-card overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
          <div className="border-b border-[var(--line)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]">
            {t('insights.recentActivity')}
          </div>
          <div className="divide-y divide-[var(--line)] text-xs">
            {changes.slice(0, 5).map((chg) => (
              <div key={chg.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-[var(--ink)]">{chg.summary}</div>
                  <div className="font-mono text-[10px] text-[var(--ink-3)]">
                    {chg.actor} · {ct('charts.itemsAffected', { count: chg.affected_count })}
                  </div>
                </div>
                {!readOnly && !chg.undone && (
                  <Button size="xs" variant="ghost" onClick={() => onUndo(chg.id)}>
                    <RotateCcw className="h-3 w-3" />
                    <span>{t('common.undo')}</span>
                  </Button>
                )}
              </div>
            ))}
            {tel.recent_events.slice(0, 6).map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <span className="truncate font-mono text-[11px] text-[var(--ink-2)]">
                  {ev.kind} · {ev.name}
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                  {ev.duration_ms}ms
                </span>
              </div>
            ))}
            {changes.length === 0 && tel.recent_events.length === 0 && (
              <div className="p-4 text-xs text-[var(--ink-3)]">{t('insights.noActivity')}</div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
