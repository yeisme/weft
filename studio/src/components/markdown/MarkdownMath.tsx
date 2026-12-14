import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { AlertTriangle, Check, Copy } from 'lucide-react'
import { host } from '../../host'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useKatex } from './useKatex'

export interface MarkdownMathProps {
  /** The TeX between the delimiters. */
  formula: string
  /** `$$ … $$` (centred, its own line) instead of inline `$ … $`. */
  display?: boolean
  /**
   * The element a *display* formula is wrapped in. Block surfaces use the default `div`; an inline
   * `$$ … $$` sits inside a paragraph, where a `div` is invalid DOM (`<p><div/></p>`), so the inline
   * renderer asks for a `span` that is laid out as a block.
   */
  as?: 'div' | 'span'
}

/**
 * One LaTeX formula, typeset offline by the lazily loaded KaTeX bundle (§4.1). While the engine
 * loads — and whenever a formula cannot be typeset — the TeX source is shown instead, so a bad
 * formula never blanks or crashes the document. Inline formulas copy their TeX on click; display
 * formulas keep click for the editor (Live mode) and expose an explicit copy button.
 */
export function MarkdownMath({ formula, display = false, as = 'div' }: MarkdownMathProps) {
  const Box = as
  const et = useEmbedsT()
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const katex = useKatex()
  const [copied, setCopied] = useState(false)
  const resetRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const result = useMemo(() => (katex ? katex.renderTex(formula, display) : null), [katex, formula, display])

  useEffect(
    () => () => {
      if (resetRef.current) clearTimeout(resetRef.current)
    },
    [],
  )

  const copy = async (e: MouseEvent | KeyboardEvent) => {
    e.stopPropagation()
    try {
      await host.copyText(formula)
      setCopied(true)
      pushToast({ tone: 'success', title: et('math.copied') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
      return
    }
    if (resetRef.current) clearTimeout(resetRef.current)
    resetRef.current = setTimeout(() => setCopied(false), 1400)
  }

  if (result?.error) {
    return display ? (
      <Box
        data-testid="weft-math-error"
        role="note"
        className="my-2.5 block rounded-[var(--radius-control)] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2"
      >
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--danger)]">
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">
            {et('math.errorTitle')} · {result.error}
          </span>
        </span>
        <span className="mt-1 block overflow-x-auto whitespace-pre-wrap break-words font-mono text-[12px] text-[var(--ink-2)]">{formula}</span>
      </Box>
    ) : (
      <code
        data-testid="weft-math-error"
        title={`${et('math.errorTitle')} · ${result.error}`}
        className="underline decoration-[var(--danger)] decoration-wavy underline-offset-2"
      >
        {formula}
      </code>
    )
  }

  if (!result) {
    // KaTeX is still on its way (or failed to load): the source stays readable meanwhile.
    return display ? (
      <Box
        data-testid="weft-math-pending"
        aria-busy="true"
        className="my-2.5 block overflow-x-auto whitespace-pre-wrap break-words rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-2 text-center font-mono text-[12px] text-[var(--ink-3)]"
      >
        {formula}
      </Box>
    ) : (
      <code data-testid="weft-math-pending" aria-busy="true" className="text-[var(--ink-3)]">
        {formula}
      </code>
    )
  }

  if (!display) {
    return (
      <span
        role="button"
        tabIndex={0}
        data-testid="weft-math-inline"
        data-copied={copied ? 'true' : undefined}
        title={et('math.copyInline')}
        aria-label={`${et('math.copyInline')}: ${formula}`}
        onClick={(e) => void copy(e)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            void copy(e)
          }
        }}
        className="cursor-copy rounded-[3px] px-px transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        dangerouslySetInnerHTML={{ __html: result.html }}
      />
    )
  }

  return (
    <Box data-testid="weft-math-block" className="group/math relative my-2.5 block rounded-[var(--radius-control)]">
      <Box
        role="math"
        aria-label={formula}
        className="block overflow-x-auto overflow-y-hidden py-0.5 text-center [&_.katex-display]:my-1"
        dangerouslySetInnerHTML={{ __html: result.html }}
      />
      <button
        type="button"
        data-testid="weft-math-copy"
        title={et('math.copyTex')}
        onClick={(e) => void copy(e)}
        className="absolute top-0.5 right-0.5 inline-flex items-center gap-1 rounded-[var(--radius-chip)] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] opacity-0 transition-opacity hover:text-[var(--ink)] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] group-hover/math:opacity-100 [@media(hover:none)]:opacity-100 cursor-pointer"
      >
        {copied ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
        <span>{et('math.copyTex')}</span>
      </button>
    </Box>
  )
}
