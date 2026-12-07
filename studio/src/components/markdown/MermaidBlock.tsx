import { useEffect, useId, useState } from 'react'
import { Check, Copy, GitBranch, Loader2 } from 'lucide-react'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface MermaidBlockProps {
  code: string
}

export function MermaidBlock({ code }: MermaidBlockProps) {
  const { t } = useI18n()
  const theme = useUIStore((s) => s.theme)
  const pushToast = useUIStore((s) => s.pushToast)
  const rawId = useId()
  const safeId = `weft-mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    const trimmed = code.trim()
    if (!trimmed) return

    void import('mermaid')
      .then(async (mod) => {
        if (cancelled) return
        const mermaid = mod.default
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: theme === 'light' ? 'neutral' : 'dark',
          fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        })
        const rendered = await mermaid.render(safeId, trimmed)
        if (!cancelled) {
          setSvg(rendered.svg)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSvg(null)
          setError(err instanceof Error ? err.message : String(err))
        }
      })

    return () => {
      cancelled = true
    }
  }, [code, safeId, theme])

  const handleCopy = async () => {
    await host.copyText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
    pushToast({ tone: 'success', title: t('markdown.codeCopied') })
  }

  return (
    <div
      data-testid="weft-mermaid-block"
      className="my-3 overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-well)] px-3 py-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-mono font-medium text-[var(--pal-violet)]">
          <GitBranch className="h-3.5 w-3.5" />
          mermaid
        </span>
        <button
          type="button"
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

      {svg ? (
        <div
          className="flex justify-center overflow-x-auto p-4"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : error ? (
        <div className="space-y-1.5 p-3">
          <div className="text-[10px] font-medium text-[var(--text-muted)]">
            {t('markdown.mermaidFallback')}
          </div>
          <pre className="overflow-x-auto rounded-xl bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {code}
          </pre>
        </div>
      ) : (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>{t('markdown.mermaidRendering')}</span>
        </div>
      )}
    </div>
  )
}
