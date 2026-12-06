import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type {
  FacetBucketDTO,
  OverviewEvidenceTrendDTO,
  OverviewStageStatDTO,
  OverviewTemplateSourcesDTO,
} from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { useI18n } from '../../i18n'
import { DRAMA_STAGES, getStageLabel } from '../drama/dramaConstants'
import { getCategoryLabel } from '../library/GalleryGrid'

const DONUT_COLORS = ['#e2b166', '#60a5fa', '#a78bfa', '#2dd4bf', '#fb7185', '#34d399']

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--bg-elevated)',
  border: '1px solid var(--border-strong)',
  borderRadius: '14px',
  fontSize: '12px',
  color: 'var(--text-primary)',
  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)',
}

interface DramaStageCoverageCardProps {
  stages: OverviewStageStatDTO[]
}

export function DramaStageCoverageCard({ stages }: DramaStageCoverageCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const byStage = new Map(stages.map((s) => [s.stage, s]))
  const data = DRAMA_STAGES.map((spec) => {
    const stat = byStage.get(spec.id)
    const ready = (stat?.ready ?? 0) + (stat?.approved ?? 0)
    const total = stat?.total ?? 0
    const draft = Math.max(0, total - ready)
    return {
      stage: getStageLabel(spec.id, locale, true),
      ready,
      draft,
    }
  })

  return (
    <section data-testid="chart-drama-stages" className="weft-card flex flex-col rounded-3xl p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CreativeIconBadge icon="clapperboard" accent="amber" size="sm" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('overview.chartDramaStages')}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {t('overview.chartDramaStagesSub')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#34d399]" />
            {isZh ? '已就绪' : 'Ready'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#e2b166]/65" />
            {isZh ? '草稿' : 'Draft'}
          </span>
        </div>
      </div>

      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={4} margin={{ top: 6, right: 6, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(154,156,166,0.12)" vertical={false} />
            <XAxis
              dataKey="stage"
              tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
            <Bar
              dataKey="ready"
              name={isZh ? '已就绪 / 已定稿' : 'Ready / Approved'}
              stackId="a"
              fill="#34d399"
              radius={[0, 0, 6, 6]}
              maxBarSize={28}
            />
            <Bar
              dataKey="draft"
              name={isZh ? '草稿' : 'Draft'}
              stackId="a"
              fill="rgba(226,177,102,0.55)"
              radius={[6, 6, 0, 0]}
              maxBarSize={28}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}

interface TemplateEcosystemCardProps {
  categories: FacetBucketDTO[]
  sources: OverviewTemplateSourcesDTO
}

export function TemplateEcosystemCard({ categories, sources }: TemplateEcosystemCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const topCategories = categories.slice(0, 6).map((c, idx) => ({
    name: getCategoryLabel(c.value, t),
    value: c.count,
    color: DONUT_COLORS[idx % DONUT_COLORS.length],
  }))

  const hasData = topCategories.some((c) => c.value > 0)
  const chartData = hasData
    ? topCategories
    : [{ name: isZh ? '暂无模板' : 'Empty', value: 1, color: 'rgba(154,156,166,0.2)' }]

  return (
    <section
      data-testid="chart-template-ecosystem"
      className="weft-card flex flex-col justify-between rounded-3xl p-5"
    >
      <div className="mb-3 flex items-center gap-2.5">
        <CreativeIconBadge icon="compass" accent="sky" size="sm" />
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t('overview.chartTemplateEco')}
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            {t('overview.chartTemplateEcoSub')}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={46}
                outerRadius={68}
                paddingAngle={hasData ? 3 : 0}
                stroke="none"
              >
                {chartData.map((entry, idx) => (
                  <Cell key={`${entry.name}-${idx}`} fill={entry.color} />
                ))}
              </Pie>
              {hasData && <Tooltip contentStyle={TOOLTIP_STYLE} />}
            </PieChart>
          </ResponsiveContainer>
        </div>

        <div className="space-y-2 text-xs">
          {topCategories.length === 0 ? (
            <p className="text-[var(--text-muted)]">
              {isZh ? '尚未索引模板分类。' : 'No template categories indexed yet.'}
            </p>
          ) : (
            topCategories.map((cat) => (
              <div key={cat.name} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 text-[var(--text-secondary)]">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span className="truncate">{cat.name}</span>
                </span>
                <span className="font-mono tabular-nums text-[var(--text-primary)]">
                  {cat.value}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-[var(--bg-well)] p-3 text-center">
        <div>
          <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {sources.local}
          </div>
          <div className="text-[10px] text-[var(--text-muted)]">
            {isZh ? '本地模板' : 'Local'}
          </div>
        </div>
        <div>
          <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {sources.remote_subscribed}
          </div>
          <div className="text-[10px] text-[var(--text-muted)]">
            {isZh ? '远程订阅' : 'Subscribed'}
          </div>
        </div>
        <div>
          <div className="text-sm font-semibold tabular-nums text-[var(--amber)]">
            {sources.remote_available}
          </div>
          <div className="text-[10px] text-[var(--text-muted)]">
            {isZh ? '远程市场' : 'Remote Market'}
          </div>
        </div>
      </div>
    </section>
  )
}

interface EvidenceTrendCardProps {
  trend: OverviewEvidenceTrendDTO[]
}

export function EvidenceTrendCard({ trend }: EvidenceTrendCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const series =
    trend.length > 0
      ? trend.map((pt) => ({
          date: pt.date.slice(5),
          total: pt.total,
          approved: pt.approved,
        }))
      : Array.from({ length: 7 }, (_, i) => ({
          date: `D-${6 - i}`,
          total: 0,
          approved: 0,
        }))

  const totalCount = series.reduce((sum, pt) => sum + pt.total, 0)

  return (
    <section
      data-testid="chart-evidence-trend"
      className="weft-card flex flex-col justify-between rounded-3xl p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CreativeIconBadge icon="sparkles" accent="violet" size="sm" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('overview.chartEvidenceTrend')}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {totalCount === 0
                ? t('overview.chartEvidenceEmpty')
                : t('overview.chartEvidenceTrendSub')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#a78bfa]" />
            {isZh ? '总产出' : 'Total'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#34d399]" />
            {isZh ? '通过' : 'Approved'}
          </span>
        </div>
      </div>

      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={series} margin={{ top: 6, right: 6, left: -22, bottom: 0 }}>
            <defs>
              <linearGradient id="weftEvTotal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#a78bfa" stopOpacity={0.38} />
                <stop offset="95%" stopColor="#a78bfa" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="weftEvApproved" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#34d399" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#34d399" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(154,156,166,0.12)" vertical={false} />
            <XAxis
              dataKey="date"
              tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Area
              type="monotone"
              dataKey="total"
              name={isZh ? '渲染总数' : 'Total Renders'}
              stroke="#a78bfa"
              strokeWidth={2}
              fill="url(#weftEvTotal)"
            />
            <Area
              type="monotone"
              dataKey="approved"
              name={isZh ? '质检通过' : 'Approved'}
              stroke="#34d399"
              strokeWidth={2}
              fill="url(#weftEvApproved)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
