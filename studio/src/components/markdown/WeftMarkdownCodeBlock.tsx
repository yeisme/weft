import { useState } from 'react'
import { Check, Copy, Hash } from 'lucide-react'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { MermaidBlock } from './MermaidBlock'
import { tokenizeCodeLine, type SyntaxToken } from './markdownTokens'

interface WeftMarkdownCodeBlockProps {
  code: string
  language?: string
}

const TOKEN_CLASSES: Record<SyntaxToken['type'], string> = {
  plain: 'text-[var(--text-primary)]',
  keyword: 'text-[var(--pal-violet)] font-medium',
  string: 'text-[var(--pal-emerald)]',
  number: 'text-[var(--pal-amber)]',
  comment: 'text-[var(--text-muted)] italic',
  key: 'text-[var(--pal-sky)]',
  var: 'rounded bg-[var(--amber-bg)] px-1 text-[var(--amber)]',
}

export function WeftMarkdownCodeBlock({ code, language }: WeftMarkdownCodeBlockProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const [copied, setCopied] = useState(false)
  const [showLines, setShowLines] = useState(false)

  const normalizedLang = (language ?? '').trim().toLowerCase()
  if (normalizedLang === 'mermaid') {
    return <MermaidBlock code={code} />
  }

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
      className="my-3 overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-well)] px-3 py-1.5 text-[11px]">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {normalizedLang || 'text'}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowLines((v) => !v)}
            aria-pressed={showLines}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] transition-colors cursor-pointer ${
              showLines
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Hash className="h-2.5 w-2.5" />
            <span>{t('markdown.lineNumbers')}</span>
          </button>
          <button
            type="button"
            data-testid="weft-code-copy-btn"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[var(--emerald)]" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copied ? t('designer.copied') : t('markdown.copyCode')}</span>
          </button>
        </div>
      </div>

      <pre className="overflow-x-auto p-3.5 font-mono text-[12px] leading-relaxed">
        <code>
          {lines.map((line, lineIdx) => {
            const tokens = tokenizeCodeLine(line, normalizedLang)
            return (
              <div key={lineIdx} className="flex">
                {showLines && (
                  <span className="mr-3 inline-block w-7 shrink-0 select-none text-right tabular-nums text-[var(--text-muted)] opacity-60">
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
