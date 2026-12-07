import { useState } from 'react'
import { Check, Copy, GitBranch, Hash } from 'lucide-react'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { tokenizeCodeLine, type SyntaxToken } from './markdownTokens'

interface WeftMarkdownCodeBlockProps {
  code: string
  language?: string
}

const TOKEN_CLASSES: Record<SyntaxToken['type'], string> = {
  plain: 'text-[var(--ink)]',
  keyword: 'text-[var(--signal)] font-medium',
  string: 'text-[var(--ok)]',
  number: 'text-[var(--star)]',
  comment: 'text-[var(--ink-3)] italic',
  key: 'text-[var(--signal)]',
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
  const pushToast = useUIStore((s) => s.pushToast)
  const [copied, setCopied] = useState(false)
  const [showLines, setShowLines] = useState(false)

  const normalizedLang = (language ?? '').trim().toLowerCase()
  const isDiagram = normalizedLang === 'mermaid' || normalizedLang === 'diagram'
  const diagramEdges = isDiagram ? parseDiagramEdges(code) : []
  const lines = code.replace(/\n$/, '').split('\n')

  const handleCopy = async () => {
    await host.copyText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
    pushToast({ tone: 'success', title: t('markdown.codeCopied') })
  }

  return (
    <div
      data-testid="weft-code-block"
      className="my-2.5 overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-rail)] px-2.5 py-1 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--ink-2)]">
          {isDiagram && <GitBranch className="h-3 w-3 text-[var(--ink-3)]" />}
          <span>{isDiagram ? `${t('markdown.diagramLabel')} · ${normalizedLang}` : normalizedLang || 'text'}</span>
        </span>
        <div className="flex items-center gap-1">
          {!isDiagram && (
            <button
              type="button"
              onClick={() => setShowLines((v) => !v)}
              aria-pressed={showLines}
              className={`inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] transition-colors cursor-pointer ${
                showLines
                  ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                  : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
              }`}
            >
              <Hash className="h-2.5 w-2.5" />
              <span>{t('markdown.lineNumbers')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="weft-code-copy-btn"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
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

      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed">
        <code>
          {lines.map((line, lineIdx) => {
            const tokens = tokenizeCodeLine(line, normalizedLang)
            return (
              <div key={lineIdx} className="flex">
                {showLines && (
                  <span className="mr-3 inline-block w-6 shrink-0 select-none text-right tabular-nums text-[var(--ink-3)]">
                    {lineIdx + 1}
                  </span>
                )}
                <span className="min-w-0 flex-1 whitespace-pre">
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
    </div>
  )
}
