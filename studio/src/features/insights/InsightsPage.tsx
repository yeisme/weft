import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, RefreshCw, RotateCcw } from 'lucide-react'
import { listChanges, undoChange } from '../../api/endpoints/changes'
import { getCreatorInsights } from '../../api/endpoints/insights'
import type { AssetStage } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { FunnelSvg, HorizontalBarList, VelocitySparkline } from './SvgCharts'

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
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const insightsQuery = useQuery({
    queryKey: queryKeys.insights,
    queryFn: ({ signal }) => getCreatorInsights(signal),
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

  const sourceMap = new Map(dist.by_source_type.map((s) => [s.source, s.count]))
  const localCnt = sourceMap.get('local') ?? 0
  const webCnt = sourceMap.get('web') ?? 0
  const aiCnt =
    (sourceMap.get('ai_chat') ?? 0) +
    (sourceMap.get('cli') ?? 0) +
    (sourceMap.get('mcp') ?? 0) +
    (sourceMap.get('skill') ?? 0)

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
    <div data-testid="insights-page" className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-6 py-3.5">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-[var(--ink)]">
            {t('insights.title')}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--ink-2)]">{t('insights.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[var(--ink-2)]">
            {t('insights.cacheHit')} · {data.index_stats.last_query_ms.toFixed(2)}ms
          </span>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              void insightsQuery.refetch()
              void changesQuery.refetch()
            }}
          >
            <RefreshCw className="h-3 w-3" />
            <span>{t('common.refresh')}</span>
          </Button>
        </div>
      </div>

      {/* BAND 1: Asset, Source & Tag Distribution */}
      <section className="border-b border-[var(--line)] px-6 py-5">
        <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          {t('insights.bandDistribution')}
        </h2>

        {/* Plain typographic 4-metric strip */}
        <div className="mb-5 grid grid-cols-2 divide-x divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] sm:grid-cols-4">
          <div className="px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {t('insights.totalAssets')}
            </div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
              {dist.total_assets.toLocaleString()}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {t('insights.sourceMix')}
            </div>
            <div className="mt-1 font-mono text-sm font-medium tabular-nums text-[var(--ink)]">
              {localCnt} / {webCnt} / {aiCnt}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {t('insights.taggedCoverage')}
            </div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
              {dist.tagged_pct}%
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {t('insights.vaultSize')}
            </div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
              {formatSize(dist.total_bytes)}
            </div>
          </div>
        </div>

        {/* 3-Column Hairline Distribution Grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-4">
            <div>
              <div className="mb-2 text-xs font-medium text-[var(--ink)]">
                {t('insights.byMediaKind')}
              </div>
              <HorizontalBarList
                items={dist.by_media_kind.map((m) => ({
                  key: m.kind,
                  label: t(`media.${m.kind}` as 'media.image'),
                  count: m.count,
                }))}
                onSelect={(k) => navigate(buildLibraryUrl({ q: `type:${k}` }))}
              />
            </div>
            <div>
              <div className="mb-2 text-xs font-medium text-[var(--ink)]">
                {t('insights.bySource')}
              </div>
              <HorizontalBarList
                accent="var(--signal)"
                items={dist.by_source_type.map((s) => ({
                  key: s.source,
                  label: t(`source.${s.source}` as 'source.local'),
                  count: s.count,
                }))}
                onSelect={(s) => navigate(buildLibraryUrl({ q: `source:${s}` }))}
              />
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <div className="mb-2 text-xs font-medium text-[var(--ink)]">
                {t('insights.topTags')}
              </div>
              <HorizontalBarList
                accent="var(--ink-2)"
                items={dist.top_tags.slice(0, 8).map((tg) => ({
                  key: tg.tag,
                  label: `#${tg.tag}`,
                  count: tg.count,
                }))}
                onSelect={(tg) => navigate(buildLibraryUrl({ q: `tag:${tg}` }))}
              />
            </div>

            {dist.top_colors.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-medium text-[var(--ink)]">
                  {t('insights.colorSpectrum')}
                </div>
                <div className="flex h-6 overflow-hidden rounded-[4px] border border-[var(--line)]">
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

          <div>
            <div className="mb-2 text-xs font-medium text-[var(--ink)]">
              {t('insights.velocity14d')}
            </div>
            <div className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-3">
              <VelocitySparkline points={dist.daily_velocity} />
            </div>
          </div>
        </div>
      </section>

      {/* BAND 2: Realization & Monetization Funnel + Next Actions */}
      <section className="border-b border-[var(--line)] px-6 py-5">
        <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          {t('insights.bandFunnel')}
        </h2>

        <FunnelSvg
          stages={funnel.stages.map((s) => ({
            ...s,
            label: t(`stage.${s.stage}` as const),
          }))}
          onSelectStage={(stage: AssetStage) => navigate(buildLibraryUrl({ q: `stage:${stage}` }))}
        />

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Monetization Summary */}
          <div className="grid grid-cols-2 divide-x divide-y divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
            {[
              [t('insights.activeProjects'), String(funnel.active_projects)],
              [t('insights.realizedProjects'), String(funnel.realized_projects)],
              [t('insights.monetizedPacks'), `${funnel.monetized_packs} (${funnel.total_exports} exp)`],
              [t('monetize.trackedRevenue'), formatRevenue(funnel.total_revenue_cents, funnel.currency)],
            ].map(([label, val]) => (
              <div key={label} className="p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{label}</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[var(--ink)]">
                  {val}
                </div>
              </div>
            ))}
          </div>

          {/* Actionable Next-to-Push Queue */}
          <div className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--line)] px-3.5 py-2 text-xs font-medium text-[var(--ink)]">
              {t('insights.nextActions')}
            </div>
            <div className="divide-y divide-[var(--line)]">
              {funnel.next_actions.length === 0 ? (
                <div className="p-3.5 text-xs text-[var(--ink-3)]">—</div>
              ) : (
                funnel.next_actions.slice(0, 6).map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => navigate(buildLibraryUrl({ q: act.query }))}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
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

      {/* BAND 3: AI CLI / MCP / Skills Collaboration Telemetry */}
      <section className="px-6 py-5">
        <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          {t('insights.bandTelemetry')}
        </h2>

        <div className="mb-4 grid grid-cols-2 divide-x divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] sm:grid-cols-4">
          {[
            [t('insights.mcpCalls'), String(tel.total_mcp_calls)],
            [t('insights.skillRuns'), String(tel.total_skill_runs)],
            [t('insights.adoptionRate'), `${tel.adoption_pct}%`],
            [t('insights.avgLatency'), `${tel.avg_latency_ms}ms`],
          ].map(([label, val]) => (
            <div key={label} className="px-4 py-3">
              <div className="text-[10px] uppercase tracking-wider text-[var(--ink-3)]">{label}</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">
                {val}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Top MCP Tools Table */}
          <div className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--line)] px-3.5 py-2 text-xs font-medium text-[var(--ink)]">
              {t('insights.topTools')}
            </div>
            {tel.top_tools.length === 0 ? (
              <div className="p-3.5 text-xs text-[var(--ink-3)]">{t('insights.noActivity')}</div>
            ) : (
              <div className="divide-y divide-[var(--line)] text-xs">
                {tel.top_tools.map((tool) => (
                  <div key={tool.name} className="flex items-center justify-between gap-2 px-3.5 py-2">
                    <span className="truncate font-mono text-[11px] text-[var(--ink)]">{tool.name}</span>
                    <div className="flex shrink-0 items-center gap-3 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                      <span>{tool.calls}×</span>
                      <span>{tool.avg_ms}ms</span>
                      {tool.error_count > 0 && (
                        <span className="text-[var(--danger)]">{tool.error_count} err</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent AI & Undoable Changes Feed */}
          <div className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--line)] px-3.5 py-2 text-xs font-medium text-[var(--ink)]">
              {t('insights.recentActivity')}
            </div>
            <div className="divide-y divide-[var(--line)] text-xs">
              {changes.slice(0, 5).map((chg) => (
                <div key={chg.id} className="flex items-center justify-between gap-2 px-3.5 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-[var(--ink)]">{chg.summary}</div>
                    <div className="font-mono text-[10px] text-[var(--ink-3)]">
                      {chg.actor} · {chg.affected_count} items
                    </div>
                  </div>
                  {!daemonReadonly && !chg.undone && (
                    <Button size="xs" variant="ghost" onClick={() => void handleUndo(chg.id)}>
                      <RotateCcw className="h-3 w-3" />
                      <span>{t('common.undo')}</span>
                    </Button>
                  )}
                </div>
              ))}
              {tel.recent_events.slice(0, 6).map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-2 px-3.5 py-2">
                  <span className="truncate font-mono text-[11px] text-[var(--ink-2)]">
                    {ev.kind} · {ev.name}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                    {ev.duration_ms}ms
                  </span>
                </div>
              ))}
              {changes.length === 0 && tel.recent_events.length === 0 && (
                <div className="p-3.5 text-xs text-[var(--ink-3)]">{t('insights.noActivity')}</div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
