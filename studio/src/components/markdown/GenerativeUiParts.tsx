import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, Check, Minus } from 'lucide-react'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { UiAssetCompare } from './UiAssetCompare'
import { UI_TONE_VAR, type UiBar, type UiSpec } from './generativeUiSpec'

// Native renderers for `weft-ui` cards. Everything is theme tokens (`--ink`, `--signal`, `--ok`,
// `--star`, `--line`, …) and plain text nodes: no scripts, no HTML from the payload, no remote
// assets. Text lives in `div`/`span` on purpose — cards render inside `.weft-prose`, whose
// unlayered `p` / `ul` / `li` rules would beat the utilities used here.

type Spec<K extends UiSpec['kind']> = Extract<UiSpec, { kind: K }>

function CardTitle({ children }: { children?: string }) {
  return children ? <div className="mb-2 text-xs font-semibold text-[var(--ink)]">{children}</div> : null
}

const TREND = {
  up: { Icon: ArrowUpRight, className: 'text-[var(--ok)]' },
  down: { Icon: ArrowDownRight, className: 'text-[var(--danger)]' },
  flat: { Icon: Minus, className: 'text-[var(--ink-3)]' },
} as const

export function UiMetrics({ spec }: { spec: Spec<'metrics'> }) {
  return (
    <div data-testid="weft-ui-metrics">
      <CardTitle>{spec.title}</CardTitle>
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(7.5rem,1fr))]">
        {spec.items.map((m, i) => {
          const { Icon, className } = TREND[m.trend]
          return (
            <div key={i} className="min-w-0 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2">
              <div className="truncate text-[10px] font-medium uppercase tracking-wide text-[var(--ink-3)]">{m.label}</div>
              <div className="mt-0.5 truncate text-lg font-semibold tabular-nums leading-tight text-[var(--ink)]">{m.value}</div>
              {m.delta && (
                <div className={`mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums ${className}`}>
                  <Icon className="h-3 w-3" aria-hidden="true" />
                  <span>{m.delta}</span>
                </div>
              )}
              {m.hint && <div className="mt-0.5 truncate text-[10px] text-[var(--ink-3)]">{m.hint}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const clip = (label: string, max: number) => (label.length > max ? `${label.slice(0, max - 1)}…` : label)

interface ChartGeometry {
  y0: number
  /** Pixel offset (from the top of the plot) of value `v`. */
  at: (v: number) => number
}

/** Bars grow from the zero line, so negative values hang below it. */
function scale(bars: UiBar[], size: number): ChartGeometry {
  const lo = Math.min(0, ...bars.map((b) => b.value))
  const hi = Math.max(0, ...bars.map((b) => b.value))
  const span = hi - lo || 1
  const at = (v: number) => ((hi - v) / span) * size
  return { y0: at(0), at }
}

function BarsVertical({ bars }: { bars: UiBar[] }) {
  const slot = 64
  const width = Math.max(320, bars.length * slot)
  const top = 20
  const plot = 124
  const height = top + plot + 30
  const { y0, at } = scale(bars, plot)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: width }} className="mx-auto block h-auto w-full" role="presentation">
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1={0} x2={width} y1={top + plot * f} y2={top + plot * f} className="stroke-[var(--line)]" strokeWidth={1} />
      ))}
      <line x1={0} x2={width} y1={top + y0} y2={top + y0} className="stroke-[var(--line-strong)]" strokeWidth={1} />
      {bars.map((b, i) => {
        const bw = Math.min(36, slot * 0.58)
        const cx = i * (width / bars.length) + width / bars.length / 2
        const y = top + Math.min(at(b.value), y0)
        const h = Math.max(Math.abs(at(b.value) - y0), b.value === 0 ? 0 : 1.5)
        return (
          <g key={i}>
            <title>{`${b.label}: ${b.display}`}</title>
            <rect x={cx - bw / 2} y={y} width={bw} height={h} rx={3} style={{ fill: UI_TONE_VAR[b.tone] }} />
            <text x={cx} y={b.value < 0 ? y + h + 12 : y - 5} textAnchor="middle" fontSize={11} className="fill-[var(--ink)] font-medium tabular-nums">
              {clip(b.display, 8)}
            </text>
            <text x={cx} y={height - 9} textAnchor="middle" fontSize={11} className="fill-[var(--ink-3)]">
              {clip(b.label, 9)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function BarsHorizontal({ bars }: { bars: UiBar[] }) {
  const row = 26
  const labelW = 104
  const barW = 190
  const width = labelW + 8 + barW + 62
  const height = bars.length * row + 6
  const { at } = scale(bars, barW)
  // `at` measures from the HIGH end of the range; mirror it into a left→right offset.
  const x = (v: number) => barW - at(v)
  const zero = x(0)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: width }} className="mx-auto block h-auto w-full" role="presentation">
      <line x1={labelW + 8 + zero} x2={labelW + 8 + zero} y1={0} y2={height} className="stroke-[var(--line-strong)]" strokeWidth={1} />
      {bars.map((b, i) => {
        const left = labelW + 8 + Math.min(x(b.value), zero)
        const w = Math.max(Math.abs(x(b.value) - zero), b.value === 0 ? 0 : 1.5)
        const cy = i * row + row / 2 + 3
        return (
          <g key={i}>
            <title>{`${b.label}: ${b.display}`}</title>
            <text x={labelW} y={cy + 3.5} textAnchor="end" fontSize={10} className="fill-[var(--ink-2)]">
              {clip(b.label, 16)}
            </text>
            <rect x={left} y={cy - 8} width={w} height={16} rx={3} style={{ fill: UI_TONE_VAR[b.tone] }} />
            <text x={left + w + 5} y={cy + 3.5} fontSize={10} className="fill-[var(--ink)] font-medium tabular-nums">
              {clip(b.display, 10)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function UiBarChart({ spec }: { spec: Spec<'bar-chart'> }) {
  const et = useEmbedsT()
  const name = spec.title ?? et('ui.chartUntitled')
  return (
    <div data-testid="weft-ui-chart" role="img" aria-label={`${et('ui.chartAria', { title: name })}: ${spec.bars.map((b) => `${b.label} ${b.display}`).join(', ')}`}>
      <CardTitle>{spec.title}</CardTitle>
      {spec.unit && <div className="mb-1 text-right text-[10px] text-[var(--ink-3)]">{spec.unit}</div>}
      {spec.horizontal ? <BarsHorizontal bars={spec.bars} /> : <BarsVertical bars={spec.bars} />}
    </div>
  )
}

function Cell({ value }: { value: string }): ReactNode {
  const et = useEmbedsT()
  // Prose table cells are top-aligned with a 1.7 line box; a flex box of that height centres the tick
  // on the text line instead of letting the icon sit on the baseline (which reads as "too high").
  if (value === '✓')
    return (
      <span className="inline-flex h-[1.7em] items-center align-top">
        <Check className="h-3.5 w-3.5 text-[var(--ok)]" aria-label={et('ui.cellYes')} />
      </span>
    )
  if (value === '—' || value === '') return <span className="text-[var(--ink-3)]">—</span>
  return value
}

// `.weft-prose th/td` rules are unlayered, so the bottom-border reset for the last row has to be inline.
const LAST_ROW_HEADER = { borderBottom: 0 } as const

export function UiComparison({ spec }: { spec: Spec<'comparison'> }) {
  const cols = Math.max(spec.columns.length, ...spec.rows.map((r) => r.values.length))
  return (
    <div data-testid="weft-ui-comparison">
      <CardTitle>{spec.title}</CardTitle>
      <div className="overflow-x-auto rounded-[var(--radius-control)] border border-[var(--line)]">
        <table>
          <thead>
            <tr>
              <th />
              {Array.from({ length: cols }, (_, i) => {
                const col = spec.columns[i]
                return (
                  <th key={i} className={col?.highlight ? 'bg-[var(--signal-bg)] text-[var(--signal)]' : undefined}>
                    {col?.label}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {spec.rows.map((row, r) => (
              <tr key={r}>
                <th scope="row" className="font-medium" style={r === spec.rows.length - 1 ? LAST_ROW_HEADER : undefined}>
                  {row.label}
                </th>
                {Array.from({ length: cols }, (_, i) => (
                  <td key={i} className={spec.columns[i]?.highlight ? 'bg-[var(--signal-bg)]' : undefined}>
                    <Cell value={row.values[i] ?? ''} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const DOT = {
  done: 'bg-[var(--ok)]',
  active: 'bg-[var(--signal)] ring-2 ring-[var(--signal-border)]',
  todo: 'bg-[var(--line-strong)]',
} as const

export function UiTimeline({ spec }: { spec: Spec<'timeline'> }) {
  return (
    <div data-testid="weft-ui-timeline">
      <CardTitle>{spec.title}</CardTitle>
      <div role="list" className="relative ml-1.5 space-y-3 border-l border-[var(--line-strong)] pl-4">
        {spec.steps.map((step, i) => (
          <div key={i} role="listitem" data-status={step.status} className="relative">
            <span aria-hidden="true" className={`absolute top-1 -left-[21.5px] h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-surface)] ${DOT[step.status]}`} />
            {step.date && <div className="font-mono text-[10px] text-[var(--ink-3)]">{step.date}</div>}
            <div className="text-xs font-semibold text-[var(--ink)]">{step.title}</div>
            {step.description && <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-2)]">{step.description}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

export function UiCards({ spec }: { spec: Spec<'cards'> }) {
  return (
    <div data-testid="weft-ui-cards">
      <CardTitle>{spec.title}</CardTitle>
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]">
        {spec.items.map((c, i) => (
          <div
            key={i}
            style={{ borderLeftColor: UI_TONE_VAR[c.tone] }}
            className="min-w-0 rounded-[var(--radius-control)] border border-l-[3px] border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2"
          >
            {c.tag && (
              <span className="mb-1 inline-block rounded-[var(--radius-micro)] border border-[var(--line)] bg-[var(--bg-surface)] px-1 text-[10px] font-medium text-[var(--ink-2)]">
                {c.tag}
              </span>
            )}
            {c.title && <div className="text-xs font-semibold text-[var(--ink)]">{c.title}</div>}
            {c.body && <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-2)]">{c.body}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

/** One decoded spec → its native component. */
export function UiSpecView({ spec }: { spec: UiSpec }) {
  switch (spec.kind) {
    case 'metrics':
      return <UiMetrics spec={spec} />
    case 'bar-chart':
      return <UiBarChart spec={spec} />
    case 'asset-compare':
      return <UiAssetCompare spec={spec} />
    case 'comparison':
      return <UiComparison spec={spec} />
    case 'timeline':
      return <UiTimeline spec={spec} />
    case 'cards':
      return <UiCards spec={spec} />
  }
}
