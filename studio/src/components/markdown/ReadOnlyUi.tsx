import { Check } from 'lucide-react'
import type { UiSpec } from './generativeUiSpec'
import { comparisonRows } from './uiComparisonText'
import { UiBarChart, UiCallout, UiCards, UiComparison, UiFigure, UiMetrics, UiSwatches, UiTimeline } from './UiFigures'

const COLOURS = /^#[0-9A-F]{6}(?:, #[0-9A-F]{6})*$/

/** The row of colours of an asset comparison, as colours. */
const coloursOf = (value: string) => (COLOURS.test(value) ? <UiSwatches colors={value.split(', ')} /> : undefined)

/** The share reader has no access to Studio stores, API routes, clipboard actions or live controls. */
function StaticFigure({ spec, locale }: { spec: UiSpec; locale: string }) {
  const zh = locale === 'zh-CN'
  switch (spec.kind) {
    case 'metrics':
      return <UiMetrics spec={spec} />
    case 'bar-chart':
      return <UiBarChart spec={spec} locale={locale} />
    case 'comparison':
      return <UiComparison spec={spec} locale={locale} />
    case 'timeline':
      return <UiTimeline spec={spec} locale={locale} />
    case 'cards':
      return <UiCards spec={spec} />
    case 'callout':
      return <UiCallout spec={spec} locale={locale} />
    case 'checklist':
      return (
        <UiFigure title={spec.title} aside={`${spec.items.filter((item) => item.checked).length} / ${spec.items.length}`}>
          <div role="list" className="ui-checks">
            {spec.items.map((item, i) => (
              <div key={i} role="listitem" className="ui-check" data-done={item.checked || undefined}>
                <span className="ui-tick" role="img" aria-label={item.checked ? (zh ? '已完成' : 'Completed') : zh ? '待办' : 'Pending'}><Check size={11} strokeWidth={3} aria-hidden="true" /></span>
                <span className="ui-check-words"><span>{item.label}</span>{item.note && <small>{item.note}</small>}</span>
              </div>
            ))}
          </div>
        </UiFigure>
      )
    case 'select-list': {
      // Only what was chosen. The others stay with whoever wrote it.
      const active = spec.options.find((o) => o.selected) ?? spec.options[0]
      return (
        <UiFigure title={spec.title}>
          {spec.description && <div className="ui-result-detail">{spec.description}</div>}
          {active && (
            <div className="ui-choice">
              <i className="ui-ring" aria-hidden="true" />
              <span className="ui-choice-words">
                <span>{active.label}{active.badge && <em>{active.badge}</em>}</span>
                {active.description && <small>{active.description}</small>}
              </span>
            </div>
          )}
        </UiFigure>
      )
    }
    case 'asset-compare': {
      const rows = comparisonRows(spec, locale)
      return (
        <UiComparison locale={locale} draw={coloursOf}
          spec={{
            kind: 'comparison', title: spec.title,
            columns: spec.items.slice(0, 2).map((item) => ({ label: item.title, highlight: false })),
            rows: rows.map(([label, ...values]) => ({ label, values: values.map((v) => (v === '—' ? '' : v)) })),
          }}
          foot={!rows.length && <div className="ui-result-detail">{zh ? '已提供的属性相同' : 'All supplied attributes match'}</div>} />
      )
    }
  }
}

export function ReadOnlyUi({ specs, locale }: { specs: UiSpec[]; locale: string }) {
  return (
    <div className="ui-result" data-testid="read-only-results">
      <div className="ui-result-body">
        {specs.map((spec, i) => <section key={i} data-result-kind={spec.kind}><StaticFigure spec={spec} locale={locale} /></section>)}
      </div>
    </div>
  )
}
