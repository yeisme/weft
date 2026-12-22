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

const TOKEN_CLASSES: Record<SyntaxToken['type'], string> = {
  plain: 'text-[var(--ink)]',
  keyword: 'text-[var(--syn-keyword,var(--signal))] font-medium',
  string: 'text-[var(--syn-string,var(--ok))]',
  number: 'text-[var(--syn-number,var(--star))]',
  comment: 'text-[var(--syn-comment,var(--ink-3))] italic',
  key: 'text-[var(--syn-keyword,var(--signal))]',
  fn: 'text-[var(--syn-fn,var(--ink))] font-medium',
  var: 'rounded-[3px] bg-[var(--star-bg)] px-1 text-[var(--star)]',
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
    <div
      data-testid="weft-code-block"
      className="weft-code-stage at-paper my-1.5 overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--code-stage,var(--bg-surface))] shadow-[var(--shadow-card)]"
    >
      <div className="weft-code-toolbar flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[var(--line)] bg-[var(--bg-rail)] px-2.5 py-1 text-[11px]">
        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--ink-2)]">
          {isDiagram && <GitBranch className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />}
          <span>{isDiagram ? `${t('markdown.diagramLabel')} · ${normalizedLang}` : normalizedLang || 'text'}</span>
          <span className="font-normal text-[var(--ink-3)] tabular-nums">· {lines.length}L</span>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {!isDiagram && (
            <>
              <button
                type="button"
                data-testid="weft-code-wrap-btn"
                onClick={() => setWrap((v) => !v)}
                aria-pressed={wrap}
                title={mt('code.toggleWrap')}
                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 py-0.5 text-[10px] transition-colors cursor-pointer ${
                  wrap
                    ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                    : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                }`}
              >
                <WrapText className="h-2.5 w-2.5 shrink-0" />
                <span>{wrap ? mt('code.wrapOn') : mt('code.wrapOff')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowLines((v) => !v)}
                aria-pressed={showLines}
                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 py-0.5 text-[10px] transition-colors cursor-pointer ${
                  showLines
                    ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                    : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                }`}
              >
                <Hash className="h-2.5 w-2.5 shrink-0" />
                <span>{t('markdown.lineNumbers')}</span>
              </button>
            </>
          )}
          {isLong && (
            <button
              type="button"
              data-testid="weft-code-collapse-btn"
              onClick={() => setCollapsed((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              {collapsed ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronUp className="h-3 w-3 shrink-0" />}
              <span>{collapsed ? ct('md.expandCode', { count: lines.length }) : ct('md.collapseCode')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="weft-code-copy-btn"
            onClick={() => void handleCopy()}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? t('common.copied') : t('markdown.copyCode')}</span>
          </button>
        </div>
      </div>

      {isDiagram && diagramEdges.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px]">
          {diagramEdges.map((edge, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)]"
            >
              <span>{edge.from}</span>
              <span className="text-[var(--ink-3)]">→</span>
              <span className="text-[var(--ink)]">{edge.to}</span>
            </span>
          ))}
        </div>
      )}

      <div className="relative">
        <pre className={`${wrap ? 'overflow-x-hidden' : 'overflow-x-auto'} p-3 font-mono text-[12px] leading-relaxed`}>
          <code>
            {visibleLines.map((line, lineIdx) => {
              const tokens = tokenizeCodeLine(line, normalizedLang)
              return (
                <div key={lineIdx} className="flex">
                  {showLines && (
                    <span className="mr-3 inline-block w-7 shrink-0 select-none text-right tabular-nums text-[var(--ink-3)]">
                      {lineIdx + 1}
                    </span>
                  )}
                  <span className={`min-w-0 flex-1 ${wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}>
                    {tokens.map((tok, tIdx) => (
                      <span key={tIdx} className={TOKEN_CLASSES[tok.type]}>
                        {tok.text}
                      </span>
                    ))}
                    {line.length === 0 ? '\n' : null}
                  </span>
                </div>
              )
            })}
          </code>
        </pre>

        {collapsed && (
          <div className="flex justify-center border-t border-[var(--line)] bg-[var(--bg-rail)]/80 py-1.5">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="inline-flex items-center gap-1 rounded-[4px] px-2.5 py-0.5 text-[11px] font-medium text-[var(--signal)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <ChevronDown className="h-3 w-3" />
              <span>{ct('md.expandCode', { count: lines.length })}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
