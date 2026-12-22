import { useState } from 'react'
import type { AssetStage } from '../../api/types.gen'
import { Spotlight } from '../../components/ui/Spotlight'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'

export interface BarDatum {
  key: string
  label: string
  count: number
}

interface HorizontalBarListProps {
  items: BarDatum[]
  onSelect?: (key: string) => void
  accent?: string
}

export function HorizontalBarList({
  items,
  onSelect,
  accent = 'var(--ink)',
}: HorizontalBarListProps) {
  const { m20t } = useM20CanvasT()
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)
  const max = Math.max(1, ...items.map((i) => i.count))
  if (items.length === 0) {
    return <div className="py-4 text-[11px] text-[var(--ink-3)]">—</div>
  }
  return (
    <div className="space-y-2">
      {items.map((item) => {
        const pct = item.count > 0 ? Math.max(3, Math.round((item.count / max) * 100)) : 0
        const sharePct = item.count > 0 ? Math.round((item.count / max) * 100) : 0
        const isActive = hoveredKey === item.key
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelect?.(item.key)}
            onMouseEnter={() => setHoveredKey(item.key)}
            onMouseLeave={() => setHoveredKey(null)}
            onFocus={() => setHoveredKey(item.key)}
            onBlur={() => setHoveredKey(null)}
            className="group block w-full text-left cursor-pointer"
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate text-[var(--ink-2)] group-hover:text-[var(--ink)]">
                {item.label}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                {isActive && (
                  <span
                    data-testid={`bar-list-tooltip-${item.key}`}
                    className="rounded-full bg-[var(--signal-bg)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--signal)]"
                  >
                    {m20t('insights.tooltipShare', { pct: sharePct })}
                  </span>
                )}
                <span>{item.count.toLocaleString()}</span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
              {pct > 0 && (
                <div
                  className="h-full rounded-full transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-hover:opacity-80"
                  style={{ width: `${pct}%`, backgroundColor: accent }}
                />
              )}
            </div>
          </button>
        )
      })}
    </div>
  )
}

interface VelocitySparklineProps {
  points: Array<{ date: string; count: number }>
}

export function VelocitySparkline({ points }: VelocitySparklineProps) {
  if (points.length === 0) {
    return <div className="py-6 text-center text-[11px] text-[var(--ink-3)]">—</div>
  }
  const max = Math.max(1, ...points.map((p) => p.count))
  const w = 280
  const h = 84
  const padX = 4
  const padY = 8
  const barGap = 3
  const barW = Math.max(4, (w - padX * 2 - barGap * (points.length - 1)) / points.length)

  return (
    <div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-24 w-full"
        role="img"
        aria-label="Capture velocity"
        data-testid="insights-velocity-svg"
      >
        <line x1="0" y1={h - padY} x2={w} y2={h - padY} stroke="var(--line)" strokeWidth="1" />
        {points.map((pt, idx) => {
          const barH = pt.count > 0 ? Math.max(4, ((h - padY * 2) * pt.count) / max) : 2
          const x = padX + idx * (barW + barGap)
          const y = h - padY - barH
          return (
            <g key={pt.date}>
              <title>{`${pt.date}: ${pt.count}`}</title>
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx="1.5"
                fill={pt.count > 0 ? 'var(--chart-1)' : 'var(--line-strong)'}
                fillOpacity={pt.count > 0 ? 0.85 : 0.4}
              />
            </g>
          )
        })}
      </svg>
      <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
        <span>{points[0]?.date.slice(5)}</span>
        <span>{points[points.length - 1]?.date.slice(5)}</span>
      </div>
    </div>
  )
}

const FUNNEL_STAGE_COLOR: Record<AssetStage, string> = {
  spark: 'var(--chart-5)',
  curated: 'var(--chart-1)',
  building: 'var(--chart-3)',
  realized: 'var(--chart-2)',
  monetized: 'var(--chart-4)',
}

interface FunnelSvgProps {
  stages: Array<{ stage: AssetStage; label: string; count: number; pct: number }>
  onSelectStage: (stage: AssetStage) => void
}

export function FunnelSvg({ stages, onSelectStage }: FunnelSvgProps) {
  const max = Math.max(1, ...stages.map((s) => s.count))
  return (
    <div className="@container">
      <div data-testid="insights-funnel-svg" className="grid grid-cols-2 gap-3 @lg:grid-cols-5">
        {stages.map((st) => {
          const barH = st.count > 0 ? Math.max(8, Math.round((st.count / max) * 56)) : 0
          const fill = FUNNEL_STAGE_COLOR[st.stage] ?? 'var(--ink-2)'
          return (
            <button
              key={st.stage}
              type="button"
              onClick={() => onSelectStage(st.stage)}
              className="group at-paper at-press weft-card-interactive flex flex-col justify-end rounded-[12px] bg-[var(--bg-surface)] p-3 text-left cursor-pointer"
            >
              <Spotlight />
              <div className="mb-2.5 flex h-16 items-end rounded-[8px] bg-[var(--bg-well)] p-1.5">
                {barH > 0 && (
                  <div
                    className="w-full rounded-[5px] transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-hover:opacity-85"
                    style={{ height: barH, backgroundColor: fill }}
                  />
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink)]">
                <span
                  className="weft-depth h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: fill }}
                />
                <span className="truncate">{st.label}</span>
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono text-[10px] tabular-nums">
                <span className="font-semibold text-[var(--ink)]">{st.count.toLocaleString()}</span>
                <span className="text-[var(--ink-3)]">{st.pct}%</span>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
