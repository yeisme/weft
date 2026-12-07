import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type {
  OverviewAgentMcpTelemetryDTO,
  OverviewMediaKindCountDTO,
} from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--bg-elevated)',
  border: '1px solid var(--border-strong)',
  borderRadius: '14px',
  fontSize: '12px',
  color: 'var(--text-primary)',
  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)',
}

const KIND_COLORS: Record<string, string> = {
  image: '#34d399',
  video: '#e2b166',
  audio: '#2dd4bf',
  document: '#60a5fa',
  interactive: '#a78bfa',
}

const KIND_LABELS: Record<string, { zh: string; en: string }> = {
  image: { zh: '图片', en: 'Image' },
  video: { zh: '视频', en: 'Video' },
  audio: { zh: '音频', en: 'Audio' },
  document: { zh: '文档', en: 'Docs' },
  interactive: { zh: '交互', en: 'HTML' },
}

interface MediaKindsMatrixCardProps {
  mediaKinds?: OverviewMediaKindCountDTO[]
  aspects: { square: number; landscape: number; wide: number; portrait: number }
  onOpenVault: () => void
}

export function MediaKindsMatrixCard({
  mediaKinds,
  aspects,
  onOpenVault,
}: MediaKindsMatrixCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const kindsData = (
    mediaKinds && mediaKinds.length > 0
      ? mediaKinds
      : [
          { kind: 'image', count: 0 },
          { kind: 'video', count: 0 },
          { kind: 'audio', count: 0 },
          { kind: 'document', count: 0 },
          { kind: 'interactive', count: 0 },
        ]
  ).map((m) => ({
    kind: KIND_LABELS[m.kind]?.[isZh ? 'zh' : 'en'] ?? m.kind,
    count: m.count,
    color: KIND_COLORS[m.kind] ?? '#818cf8',
  }))

  const radialData = [
    { name: '1:1', value: Math.max(0, aspects.square), fill: '#60a5fa' },
    { name: '4:3', value: Math.max(0, aspects.landscape), fill: '#2dd4bf' },
    { name: '16:9', value: Math.max(0, aspects.wide), fill: '#e2b166' },
    { name: '9:16', value: Math.max(0, aspects.portrait), fill: '#a78bfa' },
  ]

  return (
    <section
      data-testid="chart-media-kinds-matrix"
      onClick={onOpenVault}
      className="weft-card flex cursor-pointer flex-col justify-between rounded-3xl p-5 transition-colors hover:bg-[var(--bg-elevated)]/70"
    >
      <div className="mb-3 flex items-center gap-2.5">
        <CreativeIconBadge icon="film" accent="teal" size="sm" />
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t('overview.chartMediaKinds')}
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            {t('overview.chartMediaKindsSub')}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
        <div className="h-52 sm:col-span-7">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={kindsData} margin={{ top: 6, right: 8, left: -22, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(154,156,166,0.12)" vertical={false} />
              <XAxis
                dataKey="kind"
                interval={0}
                tick={{ fill: 'var(--text-secondary)', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Bar
                dataKey="count"
                name={isZh ? '资产数量' : 'Assets'}
                radius={[6, 6, 0, 0]}
                maxBarSize={26}
              >
                {kindsData.map((entry, idx) => (
                  <Cell key={`${entry.kind}-${idx}`} fill={entry.color} />
                ))}
              </Bar>
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div className="flex flex-col justify-between sm:col-span-5">
          <div className="h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadialBarChart
                cx="50%"
                cy="50%"
                innerRadius="28%"
                outerRadius="92%"
                data={radialData}
              >
                <RadialBar dataKey="value" cornerRadius={6} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
              </RadialBarChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
            {radialData.map((r) => (
              <div
                key={r.name}
                className="flex items-center justify-between rounded-xl bg-[var(--bg-well)] px-2 py-1"
              >
                <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: r.fill }} />
                  {r.name}
                </span>
                <span className="font-mono text-[var(--text-primary)]">{r.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

interface AgentMcpTelemetryCardProps {
  telemetry?: OverviewAgentMcpTelemetryDTO
  onOpenMcpHub: () => void
  onOpenAgent: () => void
}

export function AgentMcpTelemetryCard({
  telemetry,
  onOpenMcpHub,
  onOpenAgent,
}: AgentMcpTelemetryCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const toolData =
    telemetry?.top_tools && telemetry.top_tools.length > 0
      ? telemetry.top_tools.slice(0, 6).map((item) => ({
          name: item.name.replace(/^weft_/, ''),
          calls: item.calls,
          avg_ms: item.avg_ms,
        }))
      : [{ name: 'template_search', calls: 0, avg_ms: 0 }]

  return (
    <section
      data-testid="chart-agent-mcp-telemetry"
      className="weft-card flex flex-col justify-between rounded-3xl p-5 lg:col-span-2"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CreativeIconBadge icon="zap" accent="violet" size="sm" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('overview.chartAgentTelemetry')}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {t('overview.chartAgentTelemetrySub')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenAgent}
            className="rounded-full bg-[var(--bg-well)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Agent: {telemetry?.total_agent_runs ?? 0} runs · {telemetry?.proposals_applied ?? 0}{' '}
            {isZh ? '采纳' : 'applied'}
          </button>
          <button
            type="button"
            onClick={onOpenMcpHub}
            className="rounded-full bg-[var(--bg-well)] px-3 py-1 text-[11px] font-medium text-[var(--pal-sky)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            MCP: {telemetry?.total_mcp_calls ?? 0} calls
          </button>
        </div>
      </div>

      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={toolData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(154,156,166,0.12)" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: 'var(--text-secondary)', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              yAxisId="left"
              allowDecimals={false}
              tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              yAxisId="right"
              orientation="right"
              allowDecimals={false}
              tick={{ fill: 'var(--amber)', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Bar
              yAxisId="left"
              dataKey="calls"
              name={isZh ? '调用次数' : 'Calls'}
              fill="#a78bfa"
              radius={[6, 6, 0, 0]}
              maxBarSize={28}
            />
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="avg_ms"
              name={isZh ? '平均耗时 (ms)' : 'Avg Latency (ms)'}
              stroke="#e2b166"
              strokeWidth={2}
              dot={{ r: 3.5, fill: '#e2b166' }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {telemetry?.by_agent && telemetry.by_agent.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {telemetry.by_agent.map((ag) => (
            <Badge key={ag.agent_id} tone="neutral" className="font-mono text-[10px]">
              {ag.agent_id}: {ag.runs}r / {ag.applied}a
            </Badge>
          ))}
        </div>
      )}
    </section>
  )
}
