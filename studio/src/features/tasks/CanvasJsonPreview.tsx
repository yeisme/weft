import { useMemo, useState } from 'react'
import { Code2, Eye } from 'lucide-react'
import { UiSpecView } from '../../components/markdown/GenerativeUiParts'
import { EmbedAction, EmbedSource } from '../../components/markdown/MarkdownEmbedFrame'
import { UiChoiceKey, UiDocumentContext, useUiChoices } from '../../components/markdown/uiChoiceContext'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { figuresOf } from './canvasJsonModel'

/** Data in a note, as the figure a document would make of it. What cannot be drawn is shown as it was written. */
export function CanvasJsonPreview({ code, lang = 'json' }: { code: string; lang?: 'json' | 'weft-ui' }) {
  const { m20t } = useM20CanvasT()
  const state = useUiChoices()
  const [showSource, setShowSource] = useState(false)
  const figures = useMemo(() => figuresOf(code, lang), [code, lang])
  const source = showSource || figures.length === 0
  return (
    <div className="ui-result" style={{ marginBlock: '12px 4px' }} data-testid="canvas-json-preview" data-tools="" data-source={source || undefined} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      {figures.length > 0 && (
        <div className="ui-result-actions" data-on={source || undefined}>
          <EmbedAction testId="canvas-json-toggle" label={m20t(source ? 'canvas.jsonShowCard' : 'canvas.jsonShowSource')} icon={source ? <Eye size={14} /> : <Code2 size={14} />} pressed={source} onClick={() => setShowSource((was) => !was)} />
        </div>
      )}
      {source ? <EmbedSource code={code} testId="canvas-json-source" /> : (
        <div className="ui-result-body" data-testid="canvas-json-card">
          <UiDocumentContext.Provider value={{ state, streaming: false, mode: 'document' }}>
            {figures.map((spec, i) => <UiChoiceKey.Provider key={`${i}-${spec.kind}`} value={`${i}-${spec.kind}`}><UiSpecView spec={spec} /></UiChoiceKey.Provider>)}
          </UiDocumentContext.Provider>
        </div>
      )}
    </div>
  )
}
