import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type {
  OverviewExportTargetCountDTO,
  OverviewRadarDimensionDTO,
  OverviewStageStatDTO,
} from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { useI18n } from '../../i18n'
import { EXPORT_TARGETS } from '../drama/dramaConstants'

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--bg-elevated)',
  border: '1px solid var(--border-strong)',
  borderRadius: '14px',
  fontSize: '12px',
  color: 'var(--text-primary)',
  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)',
}

const BAR_COLORS = ['#e2b166', '#60a5fa', '#a78bfa', '#34d399', '#2dd4bf', '#fb7185', '#818cf8']

function fallbackRadar(stages: OverviewStageStatDTO[]): OverviewRadarDimensionDTO[] {
  const map = new Map(stages.map((s) => [s.stage, s]))
  const scoreFor = (stage: string) => {
    const st = map.get(stage)
    if (!st || st.total === 0) return 0
    return Math.round((st.ready / st.total) * 100)
  }
  return [
    { axis: 'story', label_zh: '剧本立项', label_en: 'Story', score: scoreFor('story') },
    { axis: 'character', label_zh: '角色定妆', label_en: 'Character', score: scoreFor('character') },
    { axis: 'scene', label_zh: '场景光影', label_en: 'Scene', score: scoreFor('scene') },
    { axis: 'shot', label_zh: '分镜视频', label_en: 'Shot', score: scoreFor('shot') },
    { axis: 'audio', label_zh: '音频配音', label_en: 'Audio', score: scoreFor('audio') },
    { axis: 'demos', label_zh: '成品 Demo', label_en: 'Demos', score: 0 },
  ]
}

interface DramaHealthRadarCardProps {
  dimensions?: OverviewRadarDimensionDTO[]
  stages: OverviewStageStatDTO[]
  onDrillDown: () => void
}

export function DramaHealthRadarCard({
  dimensions,
  stages,
  onDrillDown,
}: DramaHealthRadarCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const items = dimensions && dimensions.length > 0 ? dimensions : fallbackRadar(stages)
  const data = items.map((d) => ({
    label: isZh ? d.label_zh : d.label_en,
    score: d.score,
  }))
  const avgScore =
    data.length > 0 ? Math.round(data.reduce((s, d) => s + d.score, 0) / data.length) : 0

  return (
    <section
      data-testid="chart-drama-health-radar"
      onClick={onDrillDown}
      className="weft-card flex cursor-pointer flex-col justify-between rounded-3xl p-5 transition-colors hover:bg-[var(--bg-elevated)]/70"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CreativeIconBadge icon="aperture" accent="amber" size="sm" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('overview.chartRadar')}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">{t('overview.chartRadarSub')}</p>
          </div>
        </div>
        <span className="rounded-full bg-[var(--amber-bg)] px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--amber)]">
          {avgScore}%
        </span>
      </div>

      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={data} cx="50%" cy="50%" outerRadius="72%">
            <PolarGrid stroke="rgba(154,156,166,0.2)" />
            <PolarAngleAxis
              dataKey="label"
              tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
            />
            <PolarRadiusAxis
              angle={30}
              domain={[0, 100]}
              tick={{ fill: 'var(--text-muted)', fontSize: 9 }}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Radar
              name={isZh ? '完备度 %' : 'Readiness %'}
              dataKey="score"
              stroke="#e2b166"
              fill="#e2b166"
              fillOpacity={0.28}
              strokeWidth={2}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}

interface ExportTargetsBarCardProps {
  targets?: OverviewExportTargetCountDTO[]
  onDrillDown: () => void
}

export function ExportTargetsBarCard({ targets, onDrillDown }: ExportTargetsBarCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const labelByTarget = new Map<string, string>(
    EXPORT_TARGETS.map((spec) => [spec.id, isZh ? spec.labelZh : spec.labelEn]),
  )

  const list =
    targets && targets.length > 0
      ? targets
      : [
          { target: 'eikona_scaena', count: 0 },
          { target: 'midjourney', count: 0 },
          { target: 'kling_seedance', count: 0 },
          { target: 'production_markdown', count: 0 },
        ]

  const data = list.map((item, idx) => ({
    name: labelByTarget.get(item.target) || item.target,
    count: item.count,
    color: BAR_COLORS[idx % BAR_COLORS.length],
  }))

  return (
    <section
      data-testid="chart-export-targets"
      onClick={onDrillDown}
      className="weft-card flex cursor-pointer flex-col justify-between rounded-3xl p-5 transition-colors hover:bg-[var(--bg-elevated)]/70"
    >
      <div className="mb-3 flex items-center gap-2.5">
        <CreativeIconBadge icon="cpu" accent="indigo" size="sm" />
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t('overview.chartExportTargets')}
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            {t('overview.chartExportTargetsSub')}
          </p>
        </div>
      </div>

      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(154,156,166,0.12)" horizontal={false} />
            <XAxis
              type="number"
              allowDecimals={false}
              tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={110}
              tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
            <Bar
              dataKey="count"
              name={isZh ? '导出次数' : 'Exports'}
              radius={[0, 8, 8, 0]}
              maxBarSize={22}
            >
              {data.map((entry, idx) => (
                <Cell key={`${entry.name}-${idx}`} fill={entry.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
