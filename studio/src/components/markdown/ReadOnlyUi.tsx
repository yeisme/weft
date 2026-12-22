import type { UiSpec } from './generativeUiSpec'
import { comparisonRows } from './uiComparisonText'
import './readOnlyUi.css'

function Matrix({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <div className="paper-result-matrix" tabIndex={0}>
      <table>
        <thead><tr><th />{columns.map((label, i) => <th scope="col" key={i}>{label}</th>)}</tr></thead>
        <tbody>{rows.map(([name, ...values], i) => (
          <tr key={i}><th scope="row">{name}</th>{values.map((v, j) => <td key={j}>{v || '—'}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}

/** The share reader has no access to Studio stores, API routes, clipboard actions or live controls. */
function ResultBody({ spec, locale }: { spec: UiSpec; locale: string }) {
  const zh = locale === 'zh-CN'
  switch (spec.kind) {
    case 'checklist':
      return <div role="list">{spec.items.map((item, i) => (
        <div key={i} role="listitem" className="paper-result-line">
          <span role="img" aria-label={item.checked ? (zh ? '已完成' : 'Completed') : (zh ? '待办' : 'Pending')}>
            {item.checked ? '☑' : '☐'}
          </span>
          <div>{item.label}{item.note && <small>{item.note}</small>}</div>
        </div>
      ))}</div>
    case 'select-list': {
      const active = spec.options.find(o => o.selected) ?? spec.options[0]
      return <div>{spec.description && <small>{spec.description}</small>}
        <strong>{active?.label}</strong>{active?.badge && <span> {active.badge}</span>}{active?.description && <small>{active.description}</small>}</div>
    }
    case 'callout':
      return spec.body ? <div>{spec.body}</div> : null
    case 'metrics':
      return spec.items.map((item, i) => <div className="paper-result-line" key={i}>
        <div>{item.label}{item.hint && <small>{item.hint}</small>}</div>
        <strong>{item.value} {item.delta}</strong>
      </div>)
    case 'bar-chart': {
      const max = Math.max(1, ...spec.bars.map(b => Math.abs(b.value)))
      return spec.bars.map((b, i) => <div key={i} className="paper-result-line">
        <span>{b.label}</span><meter min={0} max={max} value={Math.abs(b.value)} aria-hidden="true" />
        <strong>{b.display}{spec.unit && !b.display.endsWith(spec.unit) && ` ${spec.unit}`}</strong>
      </div>)
    }
    case 'comparison':
      return <Matrix columns={spec.columns.map(c => c.label)} rows={spec.rows.map(r => [r.label, ...r.values])} />
    case 'asset-compare': {
      const rows = comparisonRows(spec, locale)
      return <>
        <Matrix columns={spec.items.slice(0, 2).map(item => item.title)} rows={rows} />
        {!rows.length && <small>{zh ? '已提供的属性相同' : 'All supplied attributes match'}</small>}
      </>
    }
    case 'timeline':
      return spec.steps.map((step, i) => <div className="paper-result-line" key={i}>
        <span>{step.status === 'done' ? '✓' : step.status === 'active' ? '◉' : '○'}</span>
        <div>{step.date} {step.title}{step.description && <small>{step.description}</small>}</div>
      </div>)
    case 'cards':
      return spec.items.map((item, i) => <div key={i} className="paper-result-line">
        <div><strong>{item.title}</strong> {item.tag}{item.body && <small>{item.body}</small>}</div>
      </div>)
  }
}

export function ReadOnlyUi({ specs, locale }: { specs: UiSpec[]; locale: string }) {
  return (
    <div className="paper-results" data-testid="read-only-results">
      {specs.map((spec, i) => <section key={i} data-result-kind={spec.kind}>
        {spec.title && <strong className="paper-result-title">{spec.title}</strong>}
        <ResultBody spec={spec} locale={locale} />
      </section>)}
    </div>
  )
}
