import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { Check, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import { UI_TONE_VAR, type UiBar, type UiMetric, type UiSpec, type UiTone } from './generativeUiSpec'
import './generativeUi.css'

// The figures of a generated block, drawn the same in a document, in an Agent's answer and on a shared page. Plain values and a
// language go in. No store, route or control belongs here, because the offline reader is built from this file too. Text lives in
// `div`/`span` on purpose: blocks render inside `.weft-prose`, whose unlayered `p` / `ul` / `li` rules would reach them.

type Spec<K extends UiSpec['kind']> = Extract<UiSpec, { kind: K }>

/** A tone somebody chose. The default ones say nothing, so they get no colour and no word. */
const chosenTone = (tone: UiTone | undefined) => (tone === 'ok' || tone === 'star' || tone === 'danger' ? tone : undefined)

/** How wide words are set, in ems: a Chinese character is one, a digit or a letter about six tenths. */
const widthOf = (words: string) => [...words].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e7f ? 1 : 0.62), 0)

/** An entry of a table that may be broken into lines. Shorter ones stay whole, and the table scrolls if it must. */
const wraps = (words = '') => widthOf(words) > 12 || undefined

export function UiFigure({ title, aside, tools, className = '', children, ...rest }: {
  title?: string
  /** A quiet word beside the title: the unit, how many are done. */
  aside?: ReactNode
  tools?: ReactNode
} & Omit<HTMLAttributes<HTMLDivElement>, 'title'> & { 'data-testid'?: string; 'data-tone'?: string }) {
  return (
    <div className={`ui-figure ${className}`.trim()} {...rest}>
      {(title || aside || tools) && (
        <div className="ui-figure-head">
          {title && <span className="ui-result-title">{title}</span>}
          {aside && <span className="ui-figure-aside">{aside}</span>}
          {tools && <div className="ui-figure-tools">{tools}</div>}
        </div>
      )}
      {children}
    </div>
  )
}

/** What stands before a change: an arrow where its words do not say which way it went, and ± before nothing at all, so that a lone 0 cannot be read as a part of the number. */
function lead({ delta = '', trend }: UiMetric) {
  if (/^\s*0(\.0+)?\s*%?\s*$/.test(delta)) return '±'
  if (/^\s*[+\-−±↑↓▲▼]/.test(delta)) return ''
  return trend === 'up' ? '↑ ' : trend === 'down' ? '↓ ' : ''
}

export function UiMetrics({ spec }: { spec: Spec<'metrics'> }) {
  return (
    <UiFigure data-testid="weft-ui-metrics" title={spec.title}>
      <div className="ui-numbers" style={{ '--widest': Math.max(0, ...spec.items.map((m) => widthOf(m.value))) } as CSSProperties}>
        {spec.items.map((m, i) => (
          <div key={i} className="ui-number">
            <span className="ui-number-name">{m.label}</span>
            <div className="ui-number-line">
              <span className="ui-number-value">{m.value}</span>
              {m.delta && <span className="ui-number-change" data-tone={chosenTone(m.tone)}>{lead(m)}{m.delta}</span>}
            </div>
            {m.hint && <span className="ui-number-hint">{m.hint}</span>}
          </div>
        ))}
      </div>
    </UiFigure>
  )
}

export function UiBarChart({ spec, locale }: { spec: Spec<'bar-chart'>; locale: string }) {
  const zh = locale === 'zh-CN'
  const name = spec.title ?? (zh ? '未命名图表' : 'Untitled chart')
  const lowest = Math.min(0, ...spec.bars.map((b) => b.value))
  const span = Math.max(0, ...spec.bars.map((b) => b.value)) - lowest || 1
  // The longest value on each side of zero: a bar that lies down needs that much room beyond its end.
  const widest = (below: boolean) => Math.max(0, ...spec.bars.filter((b) => (b.value < 0) === below).map((b) => widthOf(b.display)))
  const up = widest(false)
  const down = widest(true)
  // Long values and many bars do not fit side by side, so such bars lie down even if nobody asked for it.
  const across = spec.horizontal || Math.max(up, down) > 6 || spec.bars.length > 12
  const place = (b: UiBar) => ({ '--from': (Math.min(b.value, 0) - lowest) / span, '--size': Math.abs(b.value) / span }) as CSSProperties
  return (
    <UiFigure data-testid="weft-ui-chart" role="img" title={spec.title} aside={spec.unit && (zh ? `单位：${spec.unit}` : `Unit: ${spec.unit}`)}
      aria-label={`${zh ? '条形图：' : 'Bar chart: '}${name}${spec.unit ? (zh ? `（单位：${spec.unit}）` : ` (unit: ${spec.unit})`) : ''}: ${spec.bars.map((b) => `${b.label} ${b.display}`).join(', ')}`}>
      <div className="ui-bars" data-direction={across ? 'across' : 'up'} data-negative={lowest < 0 || undefined} data-long={spec.bars.some((b) => widthOf(b.label) > 6) || undefined}
        style={{ '--count': spec.bars.length, '--zero': -lowest / span, '--up': up, '--down': down } as CSSProperties}>
        {spec.bars.map((b, i) => (
          <div key={i} className="ui-bar" title={`${b.label}: ${b.display}${spec.unit && !b.display.endsWith(spec.unit) ? ` ${spec.unit}` : ''}`} style={place(b)} data-below={b.value < 0 || undefined}>
            <span className="ui-bar-name">{b.label}</span>
            <span className="ui-bar-plot">
              <i data-none={b.value === 0 || undefined} style={{ background: UI_TONE_VAR[b.tone] }} />
              <span>{b.display}</span>
            </span>
          </div>
        ))}
      </div>
    </UiFigure>
  )
}

/** Colours shown as themselves, and named for whoever cannot see them. */
export function UiSwatches({ colors }: { colors: string[] }) {
  return (
    <span className="ui-swatches" role="img" aria-label={colors.join(', ')}>
      {colors.map((color, i) => <i key={i} title={color} style={{ backgroundColor: color }} />)}
    </span>
  )
}

/** Yes and no are signs with a word for whoever cannot see them. */
function Cell({ value, locale }: { value: string; locale: string }) {
  const zh = locale === 'zh-CN'
  if (value === '✓') return <span className="ui-sign" data-sign="yes"><Check size={16} strokeWidth={2.25} role="img" aria-label={zh ? '是' : 'Yes'} /></span>
  if (value === '—' || value === '') {
    return <span className="ui-sign"><span aria-hidden="true">—</span><span className="sr-only">{value ? (zh ? '否' : 'No') : zh ? '没有填' : 'Not given'}</span></span>
  }
  return <>{value}</>
}

/**
 * A table is often written with a head for the column of row names too: then there is one column more than every row has
 * values. That head belongs in the corner, otherwise every value stands under the wrong name.
 */
function headed({ columns, rows }: Spec<'comparison'>) {
  const named = columns.length > 1 && rows.length > 0 && rows.every((row) => row.values.length === columns.length - 1)
  return named ? { corner: columns[0].label, heads: columns.slice(1) } : { corner: '', heads: columns }
}

export function UiComparison({ spec, locale, foot, draw }: {
  spec: Spec<'comparison'>
  locale: string
  foot?: ReactNode
  /** Another way to show a value than as its words. */
  draw?: (value: string) => ReactNode
}) {
  const zh = locale === 'zh-CN'
  const { corner, heads } = headed(spec)
  const columns = Array.from({ length: Math.max(heads.length, ...spec.rows.map((r) => r.values.length)) }, (_, i) => heads[i])
  return (
    <UiFigure data-testid="weft-ui-comparison" title={spec.title}>
      <div className="ui-table" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>{corner}</th>
              {columns.map((column, i) => (
                <th key={i} scope="col" data-best={column?.highlight || undefined} data-long={wraps(column?.label)}>
                  {column?.label}{column?.highlight && <span className="sr-only">{zh ? '（推荐）' : ' (recommended)'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spec.rows.map((row, r) => (
              <tr key={r}>
                <th scope="row" data-long={wraps(row.label)}>{row.label}</th>
                {columns.map((column, i) => <td key={i} data-best={column?.highlight || undefined} data-long={wraps(row.values[i])}>{draw?.(row.values[i] ?? '') ?? <Cell value={row.values[i] ?? ''} locale={locale} />}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {foot}
    </UiFigure>
  )
}

export function UiTimeline({ spec, locale }: { spec: Spec<'timeline'>; locale: string }) {
  const zh = locale === 'zh-CN'
  const state = { done: zh ? '已完成' : 'Done', active: zh ? '进行中' : 'In progress', todo: zh ? '还没开始' : 'Not started' }
  const dated = spec.steps.some((step) => step.date)
  return (
    <UiFigure data-testid="weft-ui-timeline" title={spec.title}>
      <div role="list" className="ui-steps" data-dated={dated || undefined}>
        {spec.steps.map((step, i) => (
          <div key={i} role="listitem" data-status={step.status} className="ui-step">
            {dated && <span className="ui-step-when">{step.date}</span>}
            <span className="ui-step-state" role="img" aria-label={state[step.status]}>
              {step.status === 'done' && <Check size={14} strokeWidth={2.5} aria-hidden="true" />}
            </span>
            <div className="ui-step-words">
              <span className="ui-step-name">{step.title}</span>
              {step.description && <span className="ui-step-more">{step.description}</span>}
            </div>
          </div>
        ))}
      </div>
    </UiFigure>
  )
}

export function UiCards({ spec }: { spec: Spec<'cards'> }) {
  return (
    <UiFigure data-testid="weft-ui-cards" title={spec.title}>
      <div className="ui-entries">
        {spec.items.map((entry, i) => {
          const tone = chosenTone(entry.tone)
          return (
            <div key={i} className="ui-entry">
              <div className="ui-entry-name">
                {entry.tag ? <span className="ui-entry-tag" data-tone={tone}>{entry.tag}</span> : tone && <i className="ui-entry-dot" data-tone={tone} aria-hidden="true" />}
                {entry.title && <span>{entry.title}</span>}
              </div>
              {entry.body && <div className="ui-entry-body">{entry.body}</div>}
            </div>
          )
        })}
      </div>
    </UiFigure>
  )
}

const CALLOUT_SIGN = { ok: CircleCheck, star: TriangleAlert, danger: TriangleAlert } as const
const CALLOUT_WORD = { ok: ['提示', 'Good to know'], star: ['注意', 'Note'], danger: ['警告', 'Warning'] } as const

export function UiCallout({ spec, locale }: { spec: Spec<'callout'>; locale: string }) {
  const tone = chosenTone(spec.tone)
  const Sign = tone ? CALLOUT_SIGN[tone] : Info
  const word = (tone ? CALLOUT_WORD[tone] : ['说明', 'Note'])[locale === 'zh-CN' ? 0 : 1]
  return (
    <UiFigure data-testid="weft-ui-callout" className="ui-callout" data-tone={tone}>
      <Sign size={16} role="img" aria-label={word} />
      <div>
        {spec.title && <div className="ui-result-title">{spec.title}</div>}
        {spec.body && <div className="ui-callout-body">{spec.body}</div>}
      </div>
    </UiFigure>
  )
}
