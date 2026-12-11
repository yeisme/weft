import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Download, RefreshCw } from 'lucide-react'
import { listChanges, undoChange } from '../../api/endpoints/changes'
import { getCreatorInsights } from '../../api/endpoints/insights'
import { listProjects } from '../../api/endpoints/projects'
import { listTasks, tasksQueryKeys } from '../../api/endpoints/tasks'
import { buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ActivityHeatmap } from './ActivityHeatmap'
import {
  InteractiveRingChart,
  StackedVelocityChart,
  TagCooccurrenceMatrix,
} from './AdvancedCharts'
import {
  buildInsightsCsv,
  buildInsightsJson,
  downloadTextFile,
  sliceVelocityByWindow,
  type InsightsWindow,
} from './insightsExport'
import { InsightsFunnelSection } from './InsightsFunnelSection'
import { InsightsGoalCard } from './InsightsGoalCard'
import { InsightsKpiRow } from './InsightsKpiRow'
import { InsightsTelemetrySection } from './InsightsTelemetrySection'
import { StudioPulseSection } from './StudioPulseSection'
import { HorizontalBarList } from './SvgCharts'

export function InsightsPage() {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const { m20t } = useM20CanvasT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const [windowSize, setWindowSize] = useState<InsightsWindow>('30d')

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
  const tasksQuery = useQuery({
    queryKey: tasksQueryKeys.all,
    queryFn: ({ signal }) => listTasks(undefined, signal),
    staleTime: 30_000,
    retry: false,
  })
  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
    staleTime: 30_000,
    retry: false,
  })

  const tasksDoneByDate = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of tasksQuery.data?.items ?? []) {
      if (item.status !== 'done') continue
      const iso = (item.updated_at || item.created_at || '').slice(0, 10)
      if (iso) map.set(iso, (map.get(iso) ?? 0) + 1)
    }
    return map
  }, [tasksQuery.data?.items])

  const { buildsUpdatedByDate, buildsThisWeek } = useMemo(() => {
    const map = new Map<string, number>()
    let recentCount = 0
    const weekStartIso = insightsQuery.data?.distribution.daily_velocity.slice(-7)[0]?.date ?? ''
    for (const p of projectsQuery.data?.items ?? []) {
      const iso = (p.updated_at || p.created_at || '').slice(0, 10)
      if (iso) {
        map.set(iso, (map.get(iso) ?? 0) + 1)
        if (weekStartIso && iso >= weekStartIso) recentCount += 1
      }
    }
    return { buildsUpdatedByDate: map, buildsThisWeek: recentCount }
  }, [insightsQuery.data?.distribution.daily_velocity, projectsQuery.data?.items])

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
  const windowedVelocity = sliceVelocityByWindow(dist.daily_velocity, windowSize)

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
          <SegmentedPill<InsightsWindow>
            value={windowSize}
            onChange={setWindowSize}
            size="xs"
            ariaLabel={m20t('insights.windowAria')}
            options={[
              { value: '7d', label: m20t('insights.window7d'), testId: 'insights-window-7d' },
              { value: '30d', label: m20t('insights.window30d'), testId: 'insights-window-30d' },
              { value: '90d', label: m20t('insights.window90d'), testId: 'insights-window-90d' },
              { value: 'all', label: m20t('insights.windowAll'), testId: 'insights-window-all' },
            ]}
          />
          <Button
            size="sm"
            variant="secondary"
            data-testid="insights-export-csv-btn"
            onClick={() => {
              downloadTextFile(
                `weft-insights-${windowSize}.csv`,
                buildInsightsCsv(data, windowSize),
                'text/csv;charset=utf-8',
              )
              pushToast({ tone: 'success', title: m20t('insights.exportDoneToast', { format: 'CSV' }) })
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{m20t('insights.exportCsv')}</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            data-testid="insights-export-json-btn"
            onClick={() => {
              downloadTextFile(
                `weft-insights-${windowSize}.json`,
                buildInsightsJson(data, windowSize),
                'application/json;charset=utf-8',
              )
              pushToast({ tone: 'success', title: m20t('insights.exportDoneToast', { format: 'JSON' }) })
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{m20t('insights.exportJson')}</span>
          </Button>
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

          <InsightsKpiRow distribution={dist} />

          <InsightsGoalCard dailyVelocity={dist.daily_velocity} buildsThisWeek={buildsThisWeek} />

          <ActivityHeatmap
            dailyVelocity={dist.daily_velocity}
            tasksDoneByDate={tasksDoneByDate}
            buildsUpdatedByDate={buildsUpdatedByDate}
          />

          {/* 2x2 Visual Chart Studio */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <InteractiveRingChart
              mediaSlices={mediaSlices}
              stageSlices={stageSlices}
              sourceSlices={sourceSlices}
              onSelectQuery={(q) => navigate(buildLibraryUrl({ q }))}
            />

            <StackedVelocityChart points={windowedVelocity} />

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
                  accent="var(--chart-1)"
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
        <InsightsFunnelSection funnel={funnel} />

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
