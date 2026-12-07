import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
} from 'recharts'
import type {
  OverviewCategoryTreemapDTO,
  OverviewDemoCoverageDTO,
  OverviewTranslationHealthDTO,
} from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { getCategoryLabel } from '../library/galleryHelpers'

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--bg-elevated)',
  border: '1px solid var(--border-strong)',
  borderRadius: '14px',
  fontSize: '12px',
  color: 'var(--text-primary)',
  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)',
}

interface TreemapTileProps {
  depth?: number
  x?: number
  y?: number
  width?: number
  height?: number
  name?: string
  rawCategory?: string
  count?: number
  demoCount?: number
  onSelectCategory?: (category: string) => void
}

function CustomTreemapTile({
  depth = 1,
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  name = '',
  rawCategory = '',
  count = 0,
  demoCount = 0,
  onSelectCategory,
}: TreemapTileProps) {
  if (depth !== 1 || width < 4 || height < 4) return null
  const ratio = count > 0 ? Math.min(1, demoCount / count) : 0
  const fill =
    ratio >= 0.4
      ? '#34d399'
      : ratio > 0
        ? '#e2b166'
        : '#60a5fa'
  const fillOpacity = ratio >= 0.4 ? 0.34 : ratio > 0 ? 0.28 : 0.2

  return (
    <g
      onClick={() => rawCategory && onSelectCategory?.(rawCategory)}
      style={{ cursor: 'pointer' }}
    >
      <rect
        x={x + 2}
        y={y + 2}
        width={Math.max(0, width - 4)}
        height={Math.max(0, height - 4)}
        rx={10}
        fill={fill}
        fillOpacity={fillOpacity}
        stroke={fill}
        strokeOpacity={0.55}
        strokeWidth={1}
      />
      {width > 56 && height > 34 && (
        <>
          <text
            x={x + 10}
            y={y + 20}
            fill="var(--text-primary)"
            fontSize={11}
            fontWeight={600}
          >
            {name}
          </text>
          <text
            x={x + 10}
            y={y + 35}
            fill="var(--text-secondary)"
            fontSize={10}
          >
            {count} · {demoCount} demo
          </text>
        </>
      )}
    </g>
  )
}

interface TemplateDemoTreemapCardProps {
  items?: OverviewCategoryTreemapDTO[]
  demoCoverage?: OverviewDemoCoverageDTO
  onSelectCategory: (category: string) => void
}

export function TemplateDemoTreemapCard({
  items,
  demoCoverage,
  onSelectCategory,
}: TemplateDemoTreemapCardProps) {
  const { t } = useI18n()

  const data = (items && items.length > 0 ? items : [{ category: 'general', count: 1, demo_count: 0 }]).map(
    (item) => ({
      name: getCategoryLabel(item.category, t),
      rawCategory: item.category,
      size: Math.max(1, item.count),
      count: item.count,
      demoCount: item.demo_count,
    }),
  )

  return (
    <section
      data-testid="chart-template-treemap"
      className="weft-card flex flex-col justify-between rounded-3xl p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CreativeIconBadge icon="layout-grid" accent="sky" size="sm" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('overview.chartTreemap')}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">{t('overview.chartTreemapSub')}</p>
          </div>
        </div>
        {demoCoverage && (
          <div className="flex items-center gap-1.5">
            <Badge tone="amber" className="font-mono">
              {demoCoverage.total_demos} demos
            </Badge>
            <Badge tone="emerald" className="font-mono">
              {Math.round(demoCoverage.coverage_pct)}%
            </Badge>
          </div>
        )}
      </div>

      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <Treemap
            data={data}
            dataKey="size"
            nameKey="name"
            stroke="none"
            isAnimationActive={false}
            content={<CustomTreemapTile onSelectCategory={onSelectCategory} />}
          >
            <Tooltip contentStyle={TOOLTIP_STYLE} />
          </Treemap>
        </ResponsiveContainer>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {data.slice(0, 6).map((item) => (
          <button
            key={item.rawCategory}
            type="button"
            data-testid={`treemap-drill-${item.rawCategory}`}
            onClick={() => onSelectCategory(item.rawCategory)}
            className="rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {item.name} ({item.demoCount}/{item.count})
          </button>
        ))}
      </div>
    </section>
  )
}

interface TranslationHealthBarCardProps {
  items?: OverviewTranslationHealthDTO[]
  onSelectPackage: (pkg?: string) => void
}

export function TranslationHealthBarCard({
  items,
  onSelectPackage,
}: TranslationHealthBarCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const data =
    items && items.length > 0
      ? items
      : [{ package: 'video', fresh: 0, stale: 0, missing_zh: 0 }]

  return (
    <section
      data-testid="chart-translation-health"
      className="weft-card flex flex-col justify-between rounded-3xl p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CreativeIconBadge icon="languages" accent="violet" size="sm" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('overview.chartTranslationHealth')}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {t('overview.chartTranslationHealthSub')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 text-[10.5px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#34d399]" />
            fresh
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#e2b166]" />
            stale
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#fb7185]" />
            missing_zh
          </span>
        </div>
      </div>

      <div className="h-56 w-full cursor-pointer" onClick={() => onSelectPackage()}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(154,156,166,0.12)" vertical={false} />
            <XAxis
              dataKey="package"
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
              dataKey="fresh"
              name={isZh ? '双语同步 (fresh)' : 'Fresh'}
              stackId="tr"
              fill="#34d399"
              radius={[0, 0, 4, 4]}
              maxBarSize={28}
            />
            <Bar
              dataKey="stale"
              name={isZh ? '镜像过期 (stale)' : 'Stale'}
              stackId="tr"
              fill="#e2b166"
              maxBarSize={28}
            />
            <Bar
              dataKey="missing_zh"
              name={isZh ? '待译中文 (missing_zh)' : 'Missing zh-CN'}
              stackId="tr"
              fill="#fb7185"
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {data.map((row) => (
          <button
            key={row.package}
            type="button"
            data-testid={`translation-drill-${row.package}`}
            onClick={() => onSelectPackage(row.package)}
            className="rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {row.package}: {row.stale + row.missing_zh}{' '}
            {isZh ? '待翻译' : 'to translate'}
          </button>
        ))}
      </div>
    </section>
  )
}
