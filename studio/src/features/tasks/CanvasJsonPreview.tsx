import { useMemo, useState } from 'react'
import { Code2, Eye, LayoutGrid } from 'lucide-react'
import { UiAssetCompare } from '../../components/markdown/UiAssetCompare'
import { UI_TONE_VAR, type UiSpec } from '../../components/markdown/generativeUiSpec'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { parseCanvasStructuredData, type CanvasStructuredModel } from './canvasJsonModel'

export interface CanvasJsonPreviewProps {
  code: string
  lang?: 'json' | 'weft-ui'
}

function CompactUiSpec({ spec }: { spec: UiSpec }) {
  if (spec.kind === 'asset-compare') return <UiAssetCompare spec={spec} />
  if (spec.kind === 'metrics') {
    return (
      <div className="space-y-1.5">
        {spec.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{spec.title}</div>}
        <div className="grid grid-cols-2 gap-1.5">
          {spec.items.slice(0, 6).map((m, i) => (
            <div
              key={i}
              className="min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1"
            >
              <div className="truncate text-[9.5px] text-[var(--ink-3)]">{m.label}</div>
              <div className="truncate text-xs font-semibold tabular-nums text-[var(--ink)]">{m.value}</div>
              {m.delta && <div className="truncate text-[9.5px] text-[var(--ok)]">{m.delta}</div>}
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (spec.kind === 'comparison') {
    return (
      <div className="space-y-1.5">
        {spec.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{spec.title}</div>}
        <div className="overflow-x-auto rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)]">
          <table className="w-full border-collapse text-[10px]">
            {spec.columns.length > 0 && (
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--bg-rail)] text-[var(--ink-3)]">
                  <th className="px-2 py-1 text-left font-medium" />
                  {spec.columns.map((c, idx) => (
                    <th
                      key={idx}
                      className={`px-2 py-1 text-left font-semibold ${c.highlight ? 'text-[var(--signal)]' : ''}`}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {spec.rows.slice(0, 8).map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-[var(--line)] last:border-b-0">
                  <td className="px-2 py-1 font-medium text-[var(--ink-2)]">{row.label}</td>
                  {row.values.map((val, cIdx) => (
                    <td key={cIdx} className="px-2 py-1 text-[var(--ink)]">
                      {val}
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

  if (spec.kind === 'bar-chart') {
    const maxVal = Math.max(1, ...spec.bars.map((b) => Math.abs(b.value)))
    return (
      <div className="space-y-1.5">
        {spec.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{spec.title}</div>}
        <div className="space-y-1">
          {spec.bars.slice(0, 6).map((b, i) => (
            <div key={i} className="flex items-center gap-1.5 text-[10px]">
              <span className="w-16 shrink-0 truncate text-[var(--ink-2)]">{b.label}</span>
              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--bg-well)]">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, Math.round((Math.abs(b.value) / maxVal) * 100))}%`,
                    backgroundColor: UI_TONE_VAR[b.tone],
                  }}
                />
              </div>
              <span className="shrink-0 font-mono text-[9.5px] tabular-nums text-[var(--ink)]">
                {b.display}
              </span>
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (spec.kind === 'timeline') {
    return (
      <div className="space-y-1.5">
        {spec.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{spec.title}</div>}
        <div className="space-y-1">
          {spec.steps.slice(0, 6).map((step, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[10.5px]">
              <span
                className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full"
                style={{
                  backgroundColor:
                    step.status === 'done'
                      ? 'var(--ok)'
                      : step.status === 'active'
                        ? 'var(--signal)'
                        : 'var(--ink-3)',
                }}
              />
              <div className="min-w-0 flex-1">
                <span className="font-medium text-[var(--ink)]">{step.title}</span>
                {step.date && <span className="ml-1.5 font-mono text-[9.5px] text-[var(--ink-3)]">{step.date}</span>}
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      {spec.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{spec.title}</div>}
      <div className="space-y-1">
        {spec.items.slice(0, 6).map((item, i) => (
          <div
            key={i}
            className="rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="truncate font-medium text-[var(--ink)]">{item.title}</span>
              {item.tag && (
                <span className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[9px] text-[var(--ink-2)]">
                  {item.tag}
                </span>
              )}
            </div>
            {item.body && <div className="mt-0.5 line-clamp-2 text-[10px] text-[var(--ink-2)]">{item.body}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

function StructuredModelBody({ model }: { model: CanvasStructuredModel }) {
  if (model.kind === 'weft-ui') {
    return (
      <div className="space-y-2">
        {model.specs.map((spec, idx) => (
          <CompactUiSpec key={idx} spec={spec} />
        ))}
      </div>
    )
  }

  if (model.kind === 'matrix') {
    return (
      <div className="space-y-1.5">
        {model.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{model.title}</div>}
        <div className="overflow-x-auto rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)]">
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--bg-rail)] text-[var(--ink-3)]">
                <th className="min-w-[68px] whitespace-nowrap px-2 py-1 text-left font-medium">{model.labelHeader ?? ''}</th>
                {model.columns.map((col) => (
                  <th key={col} className="whitespace-nowrap px-2 py-1 text-left font-semibold text-[var(--ink-2)]">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.rows.map((row, idx) => (
                <tr key={idx} className="border-b border-[var(--line)] last:border-b-0">
                  <td className="min-w-[68px] whitespace-nowrap px-2 py-1 font-medium text-[var(--ink-2)]">{row.label}</td>
                  {row.values.map((val, cIdx) => (
                    <td
                      key={cIdx}
                      className={`px-2 py-1 text-[var(--ink)] ${val.length <= 8 ? 'whitespace-nowrap' : 'min-w-[110px]'}`}
                    >
                      {val}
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

  if (model.kind === 'metrics') {
    return (
      <div className="space-y-1.5">
        {model.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{model.title}</div>}
        <div className="grid grid-cols-2 gap-1.5">
          {model.items.map((item, idx) => (
            <div
              key={idx}
              className="min-w-0 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1"
            >
              <div className="truncate text-[9.5px] text-[var(--ink-3)]">{item.label}</div>
              <div className="truncate text-xs font-semibold tabular-nums text-[var(--ink)]">{item.value}</div>
              {item.hint && <div className="truncate text-[9.5px] text-[var(--ink-2)]">{item.hint}</div>}
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (model.kind === 'kv') {
    return (
      <div className="space-y-1.5">
        {model.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{model.title}</div>}
        <div className="divide-y divide-[var(--line)] rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)]">
          {model.entries.map((entry) => (
            <div key={entry.key} className="flex items-baseline justify-between gap-2 px-2 py-1 text-[10.5px]">
              <span className="shrink-0 font-medium text-[var(--ink-3)]">{entry.key}</span>
              <span className="min-w-0 truncate text-right text-[var(--ink)]">{entry.value}</span>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      {model.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{model.title}</div>}
      <div className="space-y-1">
        {model.items.map((item, idx) => (
          <div
            key={idx}
            className="rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px]"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="truncate font-medium text-[var(--ink)]">{item.title}</span>
              {item.badge && (
                <span className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[9px] text-[var(--ink-2)]">
                  {item.badge}
                </span>
              )}
            </div>
            {item.subtitle && (
              <div className="mt-0.5 line-clamp-2 text-[10px] text-[var(--ink-2)]">{item.subtitle}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Compact visual mini-card for fenced `json` and `weft-ui` blocks inside Spatial Canvas sticky notes.
 */
export function CanvasJsonPreview({ code, lang = 'json' }: CanvasJsonPreviewProps) {
  const { m20t } = useM20CanvasT()
  const [showSource, setShowSource] = useState(false)
  const model = useMemo(() => parseCanvasStructuredData(code, lang), [code, lang])
  const toggleLabel = showSource ? m20t('canvas.jsonShowCard') : m20t('canvas.jsonShowSource')

  return (
    <div
      data-testid="canvas-json-preview"
      className="group/json relative rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)]/85 p-2"
    >
      <div className="mb-1 flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-wide text-[var(--ink-3)]">
          <LayoutGrid className="h-2.5 w-2.5" />
          <span>{lang === 'weft-ui' ? 'WEFT UI' : 'JSON'}</span>
        </span>

        {model && (
          <button
            type="button"
            data-testid="canvas-json-toggle"
            aria-label={toggleLabel}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              setShowSource((prev) => !prev)
            }}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--ink-2)] transition-opacity duration-[var(--dur-micro)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] md:opacity-0 md:group-hover/json:opacity-100 md:focus-visible:opacity-100 cursor-pointer"
          >
            {showSource ? <Eye className="h-2.5 w-2.5" /> : <Code2 className="h-2.5 w-2.5" />}
            <span>{toggleLabel}</span>
          </button>
        )}
      </div>

      {model && !showSource ? (
        <div data-testid="canvas-json-card">
          <StructuredModelBody model={model} />
        </div>
      ) : (
        <pre
          data-testid="canvas-json-source"
          className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] p-1.5 font-mono text-[10px] leading-relaxed text-[var(--ink-2)]"
        >
          {code}
        </pre>
      )}
    </div>
  )
}
