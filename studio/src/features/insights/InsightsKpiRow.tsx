import { GitBranch, HardDrive, Layers, Tag } from 'lucide-react'
import type { CreatorInsightsResponse } from '../../api/types.gen'
import { Spotlight } from '../../components/ui/Spotlight'
import { useCraftT } from '../../i18n/craftCopy'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { formatSize, sparkPath } from './insightsFormat'

type Distribution = CreatorInsightsResponse['distribution']

interface InsightsKpiRowProps {
  distribution: Distribution
}

const CARD =
  'insights-kpi-card at-paper at-press weft-card-interactive flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5'
const LABEL = 'text-[11px] font-medium text-[var(--ink-2)]'
const VALUE =
  'at-numeral insights-kpi-value font-mono text-xl font-semibold tracking-tight tabular-nums text-[var(--ink)]'

function Sparkline({ values, ariaLabel }: { values: number[]; ariaLabel: string }) {
  const points = sparkPath(values)
  return (
    <span role="img" aria-label={ariaLabel} className="mt-2 block w-[84px] self-end">
      <svg viewBox="0 0 84 24" aria-hidden className="h-6 w-[84px] overflow-visible">
        <polygon points={`${points} 84,24 0,24`} fill="var(--signal-bg)" stroke="none" />
        <polyline points={points} fill="none" stroke="var(--chart-1)" strokeWidth="1.5" />
      </svg>
    </span>
  )
}

export function InsightsKpiRow({ distribution }: InsightsKpiRowProps) {
  const { ct } = useCraftT()
  const spt = useM18SpacesT()

  const last7 = distribution.daily_velocity.slice(-7)
  const last7Counts = last7.map((p) => p.count)
  const sevenDayTotal = last7Counts.reduce((sum, n) => sum + n, 0)
  const sparkAria = spt('kpiSparkAria', { points: last7Counts.join(', ') })

  const sourceMap = new Map(distribution.by_source_type.map((s) => [s.source, s.count]))
  const localCnt = sourceMap.get('local') ?? 0
  const webCnt = sourceMap.get('web') ?? 0
  const aiCnt =
    (sourceMap.get('ai_chat') ?? 0) +
    (sourceMap.get('cli') ?? 0) +
    (sourceMap.get('mcp') ?? 0) +
    (sourceMap.get('skill') ?? 0)
  const sourceTotal = Math.max(1, localCnt + webCnt + aiCnt)

  const sourceSegments = [
    { key: 'local', label: ct('insights.sourceLocal'), count: localCnt, color: 'var(--chart-1)' },
    { key: 'web', label: ct('insights.sourceWeb'), count: webCnt, color: 'var(--chart-2)' },
    { key: 'ai', label: ct('insights.sourceAi'), count: aiCnt, color: 'var(--chart-3)' },
  ].map((seg) => ({ ...seg, pct: Math.round((seg.count / sourceTotal) * 100) }))

  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-3 @md:grid-cols-2 @min-[800px]:grid-cols-4">
        {/* a) Total assets */}
        <div className={CARD}>
          <Spotlight />
          <div className="flex items-center justify-between gap-2">
            <span className={LABEL}>{spt('kpiTotalAssets')}</span>
            <Layers className="weft-depth h-3.5 w-3.5 text-[var(--ink-3)]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={VALUE}>{distribution.total_assets.toLocaleString()}</span>
            <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
              {spt('kpiSevenDayTotal', { count: sevenDayTotal })}
            </span>
          </div>
          <Sparkline values={last7Counts} ariaLabel={sparkAria} />
        </div>

        {/* b) Source mix — labeled stacked proportion bar + inline legend */}
        <div data-testid="insights-source-mix-card" className={CARD}>
          <Spotlight />
          <div className="flex items-center justify-between gap-2">
            <span className={LABEL}>{spt('kpiSourceMix')}</span>
            <GitBranch className="weft-depth h-3.5 w-3.5 text-[var(--ink-3)]" />
          </div>
          <div className="mt-2.5 space-y-2">
            <div
              data-testid="insights-source-mix-bar"
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]"
            >
              {sourceSegments.map(
                (seg) =>
                  seg.count > 0 && (
                    <div
                      key={seg.key}
                      title={`${seg.label}: ${seg.count} (${seg.pct}%)`}
                      style={{
                        width: `${Math.max(4, (seg.count / sourceTotal) * 100)}%`,
                        backgroundColor: seg.color,
                      }}
                      className="h-full"
                    />
                  ),
              )}
            </div>
            <div
              data-testid="insights-source-mix-legend"
              className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--ink-2)]"
            >
              {sourceSegments.map((seg) => (
                <span key={seg.key} className="inline-flex items-center gap-1 tabular-nums">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span>{seg.label}</span>
                  <span className="font-mono font-semibold text-[var(--ink)]">{seg.count}</span>
                </span>
              ))}
            </div>
          </div>
          <Sparkline values={last7Counts} ariaLabel={sparkAria} />
        </div>

        {/* c) Tagged coverage */}
        <div className={CARD}>
          <Spotlight />
          <div className="flex items-center justify-between gap-2">
            <span className={LABEL}>{spt('kpiTagged')}</span>
            <Tag className="weft-depth h-3.5 w-3.5 text-[var(--ink-3)]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className={VALUE}>{distribution.tagged_pct}%</span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--bg-well)]">
              <div
                className="h-full rounded-full bg-[var(--ok)]"
                style={{ width: `${Math.min(100, Math.max(0, distribution.tagged_pct))}%` }}
              />
            </div>
          </div>
          <Sparkline values={last7Counts} ariaLabel={sparkAria} />
        </div>

        {/* d) Vault size */}
        <div className={CARD}>
          <Spotlight />
          <div className="flex items-center justify-between gap-2">
            <span className={LABEL}>{spt('kpiVaultSize')}</span>
            <HardDrive className="weft-depth h-3.5 w-3.5 text-[var(--ink-3)]" />
          </div>
          <div className="mt-2">
            <span className={VALUE}>{formatSize(distribution.total_bytes)}</span>
          </div>
          <Sparkline values={last7Counts} ariaLabel={sparkAria} />
        </div>
      </div>
    </div>
  )
}
