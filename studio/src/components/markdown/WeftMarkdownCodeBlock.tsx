import { useState } from 'react'
import { Check, ChevronDown, ChevronUp, Copy, GitBranch, Hash, WrapText } from 'lucide-react'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useUIStore } from '../../state/ui'
import { tokenizeCodeLine, type SyntaxToken } from './markdownTokens'

interface WeftMarkdownCodeBlockProps {
  code: string
  language?: string
}

const COLLAPSE_THRESHOLD = 16
const COLLAPSED_PREVIEW_LINES = 12

/** The window is dark in every theme, so its inks are its own (`--code-*`), never those of the page. */
const TOKEN_CLASSES: Record<SyntaxToken['type'], string | undefined> = {
  plain: undefined,
  keyword: 'text-[var(--code-syn-keyword)]',
  string: 'text-[var(--code-syn-string)]',
  number: 'text-[var(--code-syn-number)]',
  comment: 'text-[var(--code-syn-comment)] italic',
  key: 'text-[var(--code-syn-keyword)]',
  fn: 'text-[var(--code-syn-fn)]',
  var: 'rounded-[4px] bg-[color-mix(in_srgb,var(--code-syn-number)_18%,transparent)] px-1 text-[var(--code-syn-number)]',
}

function parseDiagramEdges(code: string): Array<{ from: string; to: string }> {
  const edges: Array<{ from: string; to: string }> = []
  for (const rawLine of code.split('\n')) {
    const m = /^\s*([A-Za-z0-9_[\]"'()\s-]+?)\s*(?:-->|->|==>)\s*([A-Za-z0-9_[\]"'()\s-]+)\s*$/.exec(
      rawLine.trim(),
    )
    if (m) {
      edges.push({
        from: m[1].replace(/[["\]]/g, '').trim().slice(0, 32),
        to: m[2].replace(/[["\]]/g, '').trim().slice(0, 32),
      })
    }
  }
  return edges.slice(0, 10)
}

export function WeftMarkdownCodeBlock({ code, language }: WeftMarkdownCodeBlockProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const mt = useM20EditorT()
  const pushToast = useUIStore((s) => s.pushToast)
  const normalizedLang = (language ?? '').trim().toLowerCase()
  const isDiagram = normalizedLang === 'mermaid' || normalizedLang === 'diagram'
  const diagramEdges = isDiagram ? parseDiagramEdges(code) : []
  const lines = code.replace(/\n$/, '').split('\n')
  const isLong = !isDiagram && lines.length > COLLAPSE_THRESHOLD

  const [copied, setCopied] = useState(false)
  const [showLines, setShowLines] = useState(lines.length >= 6 && !isDiagram)
  const [wrap, setWrap] = useState(false)
  const [collapsed, setCollapsed] = useState(isLong)

  const visibleLines = collapsed ? lines.slice(0, COLLAPSED_PREVIEW_LINES) : lines

  const handleCopy = async () => {
    try {
      await host.copyText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
      pushToast({ tone: 'success', title: t('markdown.codeCopied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <div data-testid="weft-code-block" className="weft-code-stage">
      <div className="weft-code-toolbar">
        <span className="inline-flex items-center gap-1.5">
          {isDiagram && <GitBranch size={13} />}
          {isDiagram ? `${t('markdown.diagramLabel')} · ${normalizedLang}` : normalizedLang || 'text'}
        </span>
        <span className="weft-code-tools">
          {!isDiagram && (
            <>
              <button type="button" data-testid="weft-code-wrap-btn" onClick={() => setWrap((v) => !v)} aria-pressed={wrap} aria-label={mt('code.toggleWrap')} title={mt('code.toggleWrap')}><WrapText size={14} /></button>
              <button type="button" onClick={() => setShowLines((v) => !v)} aria-pressed={showLines} aria-label={t('markdown.lineNumbers')} title={t('markdown.lineNumbers')}><Hash size={14} /></button>
            </>
          )}
          {isLong && !collapsed && (
            <button type="button" data-testid="weft-code-collapse-btn" onClick={() => setCollapsed(true)}><ChevronUp size={14} />{ct('md.collapseCode')}</button>
          )}
          <button type="button" data-testid="weft-code-copy-btn" onClick={() => void handleCopy()}>
            {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? t('common.copied') : t('markdown.copyCode')}
          </button>
        </span>
      </div>

      {isDiagram && diagramEdges.length > 0 && (
        <ul className="flex list-none flex-wrap gap-x-4 gap-y-1 !my-0 !px-4 pb-2 text-[13px]">
          {diagramEdges.map((edge, idx) => <li key={idx} className="!m-0 !p-0"><span>{edge.from}</span> <span className="opacity-60">→</span> <span>{edge.to}</span></li>)}
        </ul>
      )}

      <pre className={wrap ? 'overflow-x-hidden' : 'overflow-x-auto'}>
        <code>
          {visibleLines.map((line, lineIdx) => (
            <div key={lineIdx} className="flex">
              {showLines && <span className="mr-4 w-6 shrink-0 text-right tabular-nums opacity-45 select-none">{lineIdx + 1}</span>}
              <span className={`min-w-0 flex-1 ${wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}>
                {tokenizeCodeLine(line, normalizedLang).map((tok, tIdx) => <span key={tIdx} className={TOKEN_CLASSES[tok.type]}>{tok.text}</span>)}
                {line.length === 0 ? '\n' : null}
              </span>
            </div>
          ))}
        </code>
      </pre>

      {collapsed && (
        <button type="button" data-testid="weft-code-collapse-btn" onClick={() => setCollapsed(false)} className="weft-code-more"><ChevronDown size={14} />{ct('md.expandCode', { count: lines.length })}</button>
      )}
    </div>
  )
}
