import { useMemo, useState } from 'react'
import { AppWindow, Code2, Eye, LayoutDashboard, Maximize2, Minimize2 } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { UiSpecView } from './GenerativeUiParts'
import { parseWeftUi, specHasContent } from './generativeUiSpec'
import { HTML_PREVIEW_MAX_CHARS } from './htmlPreviewDoc'
import { HtmlPreviewFrame } from './HtmlPreviewFrame'
import { EmbedAction, EmbedFrame, EmbedNote, EmbedSource } from './MarkdownEmbedFrame'

export type GenerativeFenceKind = 'weft-ui' | 'html-preview'

/** Fence languages this block owns, so the renderer can route without knowing the details. */
export const isGenerativeFence = (language: string): language is GenerativeFenceKind => language === 'weft-ui' || language === 'html-preview'

/** A ```weft-ui fence: declarative JSON drawn with native, theme-token components (no script, no HTML). */
function WeftUiCard({ code }: { code: string }) {
  const et = useEmbedsT()
  const { locale } = useI18n()
  const parsed = useMemo(() => parseWeftUi(code), [code])
  const [showSource, setShowSource] = useState(false)

  const specs = parsed.ok ? parsed.specs.filter(specHasContent) : []
  const drawable = specs.length > 0
  const badge = specs.length === 1 && specs[0].kind === 'asset-compare'
    ? (locale === 'zh-CN' ? `${specs[0].items.length} 项素材` : `${specs[0].items.length} assets`)
    : et('ui.badge')
  // A fence that is still streaming in is not an error: stay quiet until it parses.
  const streaming = !parsed.ok && parsed.reason === 'json' && !/[}\]]\s*$/.test(code.trim())
  const note = !parsed.ok
    ? streaming
      ? et('ui.streaming')
      : parsed.reason === 'unsupported'
        ? et('ui.unknown', { kind: parsed.kind || '?' })
        : parsed.reason === 'invalid'
          ? locale === 'zh-CN' ? '素材对照数据无效，已显示源码。' : 'Invalid asset comparison data. Showing source.'
          : et('ui.invalid')
    : drawable
      ? null
      : et('ui.empty')

  return (
    <EmbedFrame
      testId="weft-ui-block"
      label={badge}
      icon={<LayoutDashboard className="h-3 w-3" />}
      badge={badge}
      actions={
        <EmbedAction
          testId="weft-ui-toggle-source"
          label={showSource || !drawable ? et('ui.showPreview') : et('ui.showSource')}
          icon={showSource ? <Eye className="h-3.5 w-3.5" /> : <Code2 className="h-3.5 w-3.5" />}
          pressed={showSource}
          disabled={!drawable}
          onClick={() => setShowSource((v) => !v)}
        />
      }
      footer={
        note && (
          <EmbedNote testId={streaming ? 'weft-ui-streaming' : 'weft-ui-invalid'} tone={streaming ? 'muted' : 'warn'}>
            {note}
          </EmbedNote>
        )
      }
    >
      {drawable && !showSource ? (
        <div data-testid="weft-ui-render" className="space-y-4 p-3">
          {specs.map((spec, i) => (
            <UiSpecView key={i} spec={spec} />
          ))}
        </div>
      ) : (
        <EmbedSource code={code} testId="weft-ui-source" />
      )}
    </EmbedFrame>
  )
}

/** A ```html-preview fence: the agent's HTML in an isolated, scripts-only sandbox with the theme injected. */
function HtmlPreviewCard({ code }: { code: string }) {
  const et = useEmbedsT()
  const [showSource, setShowSource] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const tooLarge = code.length > HTML_PREVIEW_MAX_CHARS
  const runnable = !tooLarge && code.trim().length > 0

  return (
    <EmbedFrame
      testId="weft-html-preview"
      label={et('html.badge')}
      icon={<AppWindow className="h-3 w-3" />}
      badge={et('html.badge')}
      actions={
        <>
          <EmbedAction
            testId="weft-html-toggle-source"
            label={showSource || !runnable ? et('html.showPreview') : et('html.showSource')}
            icon={showSource ? <Eye className="h-3.5 w-3.5" /> : <Code2 className="h-3.5 w-3.5" />}
            pressed={showSource}
            disabled={!runnable}
            onClick={() => setShowSource((v) => !v)}
          />
          <EmbedAction
            testId="weft-html-toggle-expand"
            label={expanded ? et('html.collapse') : et('html.expand')}
            icon={expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            pressed={expanded}
            disabled={!runnable || showSource}
            onClick={() => setExpanded((v) => !v)}
          />
        </>
      }
      footer={
        tooLarge ? (
          <EmbedNote testId="weft-html-too-large" tone="warn">
            {et('html.tooLarge')}
          </EmbedNote>
        ) : runnable && !showSource ? (
          // Honest about the limit: the sandbox inherits the app's CSP, which may refuse inline scripts.
          <EmbedNote testId="weft-html-note">{et('html.note')}</EmbedNote>
        ) : null
      }
    >
      {runnable && !showSource ? <HtmlPreviewFrame html={code} expanded={expanded} /> : <EmbedSource code={code} testId="weft-html-source" />}
    </EmbedFrame>
  )
}

export function MarkdownGenerativeUiBlock({ code, kind }: { code: string; kind: GenerativeFenceKind }) {
  return kind === 'weft-ui' ? <WeftUiCard code={code} /> : <HtmlPreviewCard code={code} />
}
