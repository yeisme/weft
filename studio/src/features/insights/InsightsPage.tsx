import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  GitBranch,
  HardDrive,
  Layers,
  RefreshCw,
  Tag,
} from 'lucide-react'
import { listChanges, undoChange } from '../../api/endpoints/changes'
import { getCreatorInsights } from '../../api/endpoints/insights'
import type { AssetStage } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  InteractiveRingChart,
  StackedVelocityChart,
  TagCooccurrenceMatrix,
} from './AdvancedCharts'
import { InsightsTelemetrySection } from './InsightsTelemetrySection'
import { StudioPulseSection } from './StudioPulseSection'
import { FunnelSvg, HorizontalBarList } from './SvgCharts'

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function formatRevenue(cents: number, currency = 'USD'): string {
  const val = (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)
  return currency === 'CNY' ? `¥${val}` : `$${val}`
}

export function InsightsPage() {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const insightsQuery = useQuery({
    queryKey: [...queryKeys.insights, locale] as const,
    queryFn: ({ signal }) => getCreatorInsights(locale, signal),
    staleTime: 10_000,
  })

  const changesQuery = useQuery({
    queryKey: queryKeys.changes,
    queryFn: ({ signal }) => listChanges(10, signal),
    staleTime: 15_000,
  })

  const data = insightsQuery.data
  const changes = changesQuery.data?.items ?? []

  if (insightsQuery.isLoading || !data) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[var(--ink-3)]">
        {t('common.loading')}
      </div>
    )
  }

  const dist = data.distribution
  const funnel = data.funnel
  const tel = data.telemetry
  const cooccurrence = data.tag_cooccurrence ?? dist.tag_cooccurrence ?? []

  const sourceMap = new Map(dist.by_source_type.map((s) => [s.source, s.count]))
  const localCnt = sourceMap.get('local') ?? 0
  const webCnt = sourceMap.get('web') ?? 0
  const aiCnt =
    (sourceMap.get('ai_chat') ?? 0) +
    (sourceMap.get('cli') ?? 0) +
    (sourceMap.get('mcp') ?? 0) +
    (sourceMap.get('skill') ?? 0)
  const sourceTotal = Math.max(1, localCnt + webCnt + aiCnt)

  const sourceSegments = [
    { key: 'local', label: ct('insights.sourceLocal'), count: localCnt, color: 'var(--chart-1, #2563eb)' },
    { key: 'web', label: ct('insights.sourceWeb'), count: webCnt, color: 'var(--chart-2, #059669)' },
    { key: 'ai', label: ct('insights.sourceAi'), count: aiCnt, color: 'var(--chart-3, #c27803)' },
  ].map((seg) => ({ ...seg, pct: Math.round((seg.count / sourceTotal) * 100) }))

  const mediaSlices = dist.by_media_kind.map((m) => ({
    key: m.kind,
    label: t(`media.${m.kind}` as 'media.image'),
    count: m.count,
    query: `type:${m.kind}`,
  }))
  const stageSlices = funnel.stages.map((s) => ({
    key: s.stage,
    label: t(`stage.${s.stage}` as const),
    count: s.count,
    query: `stage:${s.stage}`,
  }))
  const sourceSlices = dist.by_source_type.map((s) => ({
    key: s.source,
    label: t(`source.${s.source}` as 'source.local'),
    count: s.count,
    query: `source:${s.source}`,
  }))

  const handleUndo = async (changeId: string) => {
    try {
      const res = await undoChange(changeId)
      void qc.invalidateQueries({ queryKey: queryKeys.changes })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      pushToast({ tone: 'success', title: t('library.undoApplied', { count: res.restored_count }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <PageFrame
      testId="insights-page"
      title={t('insights.title')}
      subtitle={t('insights.subtitle')}
      bottomClearance
      actions={
        <>
          <span className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[10px] tabular-nums text-[var(--ink-2)]">
            {t('insights.cacheHit')} · {data.index_stats.last_query_ms.toFixed(2)}ms
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              void insightsQuery.refetch()
              void changesQuery.refetch()
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{t('common.refresh')}</span>
          </Button>
        </>
      }
    >
      <div className="space-y-7">
        {/* M14 Studio Pulse Bento */}
        {data.studio_pulse && <StudioPulseSection pulse={data.studio_pulse} />}

        {/* Distribution & 2x2 Visual Chart Studio */}
        <section className="space-y-4">
          <h2 className="text-xs font-semibold tracking-tight text-[var(--ink-2)]">
            {ct('insights.sectionDistribution')}
          </h2>

          {/* 4 Rounded Bento KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="weft-card flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--ink-2)]">
                  {t('insights.totalAssets')}
                </span>
                <Layers className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              </div>
              <div className="mt-2 font-mono text-xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
                {dist.total_assets.toLocaleString()}
              </div>
            </div>

            {/* Labeled Visual Stacked Proportion Bar for Source Mix */}
            <div
              data-testid="insights-source-mix-card"
              className="weft-card flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--ink-2)]">
                  {t('insights.sourceMix')}
                </span>
                <GitBranch className="h-3.5 w-3.5 text-[var(--ink-3)]" />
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
                          className="h-full transition-all"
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
            </div>

            <div className="weft-card flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--ink-2)]">
                  {t('insights.taggedCoverage')}
                </span>
                <Tag className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
                  {dist.tagged_pct}%
                </span>
                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--bg-well)]">
                  <div
                    className="h-full rounded-full bg-[var(--ok)]"
                    style={{ width: `${Math.min(100, Math.max(0, dist.tagged_pct))}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="weft-card flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--ink-2)]">
                  {t('insights.vaultSize')}
                </span>
                <HardDrive className="h-3.5 w-3.5 text-[var(--ink-3)]" />
              </div>
              <div className="mt-2 font-mono text-xl font-semibold tracking-tight tabular-nums text-[var(--ink)]">
                {formatSize(dist.total_bytes)}
              </div>
            </div>
          </div>

          {/* 2x2 Visual Chart Studio */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <InteractiveRingChart
              mediaSlices={mediaSlices}
              stageSlices={stageSlices}
              sourceSlices={sourceSlices}
              onSelectQuery={(q) => navigate(buildLibraryUrl({ q }))}
            />

            <StackedVelocityChart points={dist.daily_velocity} />

            <TagCooccurrenceMatrix
              pairs={cooccurrence}
              onSelectPair={(a, b) => navigate(buildLibraryUrl({ q: `tag:${a} tag:${b}` }))}
            />

            <div className="weft-card flex flex-col justify-between gap-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4">
              <div>
                <h3 className="mb-2.5 text-xs font-semibold text-[var(--ink)]">
                  {ct('charts.paletteSpectrum')}
                </h3>
                <HorizontalBarList
                  accent="var(--chart-1, #2563eb)"
                  items={dist.top_tags.slice(0, 6).map((tg) => ({
                    key: tg.tag,
                    label: `#${tg.tag}`,
                    count: tg.count,
                  }))}
                  onSelect={(tg) => navigate(buildLibraryUrl({ q: `tag:${tg}` }))}
                />
              </div>

              {dist.top_colors.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-2)]">
                    {t('insights.colorSpectrum')}
                  </div>
                  <div className="flex h-6 overflow-hidden rounded-[8px] border border-[var(--line)]">
                    {dist.top_colors.slice(0, 8).map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        title={hex}
                        onClick={() => navigate(buildLibraryUrl({ q: `color:${hex}` }))}
                        style={{ backgroundColor: hex }}
                        className="flex-1 transition-opacity hover:opacity-80 cursor-pointer"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Creation Funnel & Next Actions */}
        <section className="space-y-4 border-t border-[var(--line)] pt-6">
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

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="grid grid-cols-2 gap-3">
              {[
                [t('insights.activeProjects'), String(funnel.active_projects)],
                [t('insights.realizedProjects'), String(funnel.realized_projects)],
                [
                  t('insights.monetizedPacks'),
                  `${funnel.monetized_packs} · ${ct('charts.exportsShort', { count: funnel.total_exports })}`,
                ],
                [t('monetize.trackedRevenue'), formatRevenue(funnel.total_revenue_cents, funnel.currency)],
              ].map(([label, val]) => (
                <div
                  key={label}
                  className="weft-card rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
                >
                  <div className="text-[11px] font-medium text-[var(--ink-2)]">{label}</div>
                  <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-[var(--ink)]">
                    {val}
                  </div>
                </div>
              ))}
            </div>

            <div className="weft-card overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
              <div className="border-b border-[var(--line)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]">
                {t('insights.nextActions')}
              </div>
              <div className="divide-y divide-[var(--line)]">
                {funnel.next_actions.length === 0 ? (
                  <div className="p-4 text-xs text-[var(--ink-3)]">—</div>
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

        {/* Local Tools & Skills Telemetry */}
        <InsightsTelemetrySection
          telemetry={tel}
          changes={changes}
          readOnly={daemonReadonly}
          onUndo={(changeId) => void handleUndo(changeId)}
        />
      </div>
    </PageFrame>
  )
}
