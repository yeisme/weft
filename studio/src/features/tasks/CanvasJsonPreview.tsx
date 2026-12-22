import { useMemo, useState } from 'react'
import { Code2, Eye, LayoutGrid } from 'lucide-react'
import { UiSpecView } from '../../components/markdown/GenerativeUiParts'
import { UiChoiceKey, UiDocumentContext, useUiChoices } from '../../components/markdown/uiChoiceContext'
import '../../components/markdown/generativeUi.css'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { parseCanvasStructuredData, type CanvasStructuredModel } from './canvasJsonModel'

export interface CanvasJsonPreviewProps {
  code: string
  lang?: 'json' | 'weft-ui'
}

function StructuredModelBody({ model }: { model: CanvasStructuredModel }) {
  if (model.kind === 'weft-ui') {
    return (
      <div className="space-y-2">
        {model.specs.map((spec, idx) => (
          <UiChoiceKey.Provider key={idx} value={`${idx}-${spec.kind}`}><UiSpecView spec={spec} /></UiChoiceKey.Provider>
        ))}
      </div>
    )
  }

  if (model.kind === 'matrix') {
    return (
      <div className="space-y-1.5">
        {model.title && <div className="text-[11px] font-semibold text-[var(--ink)]">{model.title}</div>}
        <div className="overflow-x-auto rounded-[var(--radius-chip)] bg-[var(--bg-surface)]">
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
              className="min-w-0 rounded-[var(--radius-chip)] bg-[var(--bg-surface)] px-2 py-1"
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
        <div className="divide-y divide-[var(--line)] rounded-[var(--radius-chip)] bg-[var(--bg-surface)]">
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
            className="rounded-[var(--radius-chip)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px]"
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
  const state = useUiChoices()
  const [showSource, setShowSource] = useState(false)
  const model = useMemo(() => parseCanvasStructuredData(code, lang), [code, lang])
  const toggleLabel = showSource ? m20t('canvas.jsonShowCard') : m20t('canvas.jsonShowSource')

  return (
    <div
      data-testid="canvas-json-preview"
      className="group/json relative min-w-0 py-1"
      onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}
    >
      <div className="mb-1 flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">
          {(lang === 'json' || showSource) && <><LayoutGrid size={12} /><span>{lang}</span></>}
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
          <UiDocumentContext.Provider value={{ state, streaming: false, mode: 'document' }}>
            <StructuredModelBody model={model} />
          </UiDocumentContext.Provider>
        </div>
      ) : (
        <pre
          data-testid="canvas-json-source"
          className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-chip)] bg-[var(--bg-surface)] p-1.5 font-mono text-[10px] leading-relaxed text-[var(--ink-2)]"
        >
          {code}
        </pre>
      )}
    </div>
  )
}
