import { useContext, useMemo, useState } from 'react'
import { AppWindow, Code2, Copy, Eye, Maximize2, Minimize2 } from 'lucide-react'
import { host } from '../../host'
import { useUIStore } from '../../state/ui'
import { useI18n } from '../../i18n'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { UiSpecView } from './GenerativeUiParts'
import { parseWeftUiStreaming, specHasContent } from './generativeUiSpec'
import { HTML_PREVIEW_MAX_CHARS } from './htmlPreviewDoc'
import { HtmlPreviewFrame } from './HtmlPreviewFrame'
import { EmbedAction, EmbedFrame, EmbedNote, EmbedSource } from './MarkdownEmbedFrame'
import { MDX_UI_ROOT_TAGS, parseMdxUiStreaming } from './mdxGenerativeUi'
import { choiceKey } from './uiDocument'
import { isUiLanguage, type UiLanguage } from './uiSource'
import { UiChoiceKey, UiDocumentContext } from './uiChoiceContext'
import { ReadOnlyUi } from './ReadOnlyUi'

export type GenerativeFenceKind = UiLanguage | 'html-preview'

export const isGenerativeFence = (language: string): language is GenerativeFenceKind =>
  isUiLanguage(language) || language === 'html-preview'

function ResultBlock({ kind, code, unclosed, line }: {
  kind: UiLanguage; code: string; unclosed: boolean; line: number
}) {
  const scope = useContext(UiDocumentContext)
  const { t, locale } = useI18n()
  const et = useEmbedsT()
  const pushToast = useUIStore(s => s.pushToast)
  const [showSource, setShowSource] = useState(false)
  const mdx = kind !== 'weft-ui'
  const id = mdx ? 'mdx-ui' : 'weft-ui'
  const live = unclosed && Boolean(scope?.streaming)
  const parsed = useMemo(() => mdx ? parseMdxUiStreaming(code, live) : parseWeftUiStreaming(code, live), [mdx, code, live])
  const specs = parsed.ok && (!unclosed || live) ? parsed.specs.filter(specHasContent) : []
  const drawable = specs.length > 0
  const sourceVisible = showSource || (!drawable && !live)
  const reply = scope?.mode === 'reply'
  const name = specs[0]?.title || et('ui.badge')
  const invalid = mdx || unclosed ? et('ui.incomplete')
    : !parsed.ok && parsed.reason === 'unsupported' ? et('ui.unknown', { kind: 'kind' in parsed ? parsed.kind || '?' : '?' })
      : !parsed.ok && parsed.reason === 'invalid' ? et('ui.compareInvalid')
        : !parsed.ok ? et('ui.invalid') : et('ui.empty')

  if (scope?.mode === 'readonly') {
    return drawable ? <ReadOnlyUi specs={specs} locale={locale} /> : <div role="note" className="ui-result-note">{et('ui.unavailable')}</div>
  }

  const copySource = async () => {
    try {
      await host.copyText(code)
      pushToast({ tone: 'success', title: t('common.copied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }
  return (
    <div role="group" aria-label={name} data-testid={`${id}-block`}
      className="ui-result" data-tools="" data-reply={reply || undefined} data-source={sourceVisible || undefined}
      onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}
    >
      <div className="ui-result-actions" data-on={sourceVisible || undefined}>
        {sourceVisible && <EmbedAction testId={`${id}-copy-source`} label={et('ui.copySource')}
          icon={<Copy size={14} />} onClick={() => void copySource()} />}
        <EmbedAction testId={`${id}-toggle-source`}
          label={sourceVisible ? et('ui.showPreview') : et('ui.showSource')}
          icon={sourceVisible ? <Eye size={14} /> : <Code2 size={14} />}
          pressed={sourceVisible} disabled={!drawable && !live} onClick={() => setShowSource(v => !v)} />
      </div>
      {sourceVisible ? (
        <>
          {!drawable && !live && <EmbedNote testId={`${id}-invalid`} tone="warn">{invalid}</EmbedNote>}
          <EmbedSource code={code} testId={`${id}-source`} />
        </>
      ) : (
        <div data-testid={`${id}-render`} className="ui-result-body" data-streaming={String(live)} aria-busy={live}>
          {specs.map((spec, i) => {
            const key = choiceKey(line, i, spec)
            return <UiChoiceKey.Provider key={key} value={key}><UiSpecView spec={spec} /></UiChoiceKey.Provider>
          })}
          {live && (
            <div data-testid={`${id}-streaming`} className="ui-result-progress">
              <span data-testid="mdx-ui-streaming-shimmer">
                {reply ? null : et('ui.streaming')}
                {'pendingLabel' in parsed && parsed.pendingLabel && !MDX_UI_ROOT_TAGS.some(tag => tag === parsed.pendingLabel) ? ` ${parsed.pendingLabel}` : null}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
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

export function MarkdownGenerativeUiBlock({
  code, kind, sourceLine = 0, unclosed = false,
}: {
  code: string
  kind: GenerativeFenceKind
  sourceLine?: number
  unclosed?: boolean
}) {
  if (kind === 'html-preview') return <HtmlPreviewCard code={code} />
  return <ResultBlock kind={kind} code={code} line={sourceLine} unclosed={unclosed} />
}
