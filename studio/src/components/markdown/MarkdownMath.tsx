import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Check, Copy } from 'lucide-react'
import { host } from '../../host'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import './embeds.css'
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
      <Box data-testid="weft-math-error" role="note" className="weft-embed weft-formula-wrong">
        <span className="weft-embed-source">{formula}</span>
        <span className="weft-embed-note" data-tone="danger">{et('math.errorTitle')} · {result.error}</span>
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
      <Box data-testid="weft-math-pending" aria-busy="true" className="weft-formula-raw">{formula}</Box>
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
        className="weft-formula-inline"
        dangerouslySetInnerHTML={{ __html: result.html }}
      />
    )
  }

  return (
    <Box data-testid="weft-math-block" className="weft-formula">
      <Box role="math" aria-label={formula} className="weft-formula-set" dangerouslySetInnerHTML={{ __html: result.html }} />
      <button type="button" data-testid="weft-math-copy" data-size="sm" title={et('math.copyTex')} aria-label={et('math.copyTex')} onClick={(e) => void copy(e)} className="weft-icon-btn weft-formula-copy">
        {copied ? <Check size={14} className="text-[var(--ok)]" /> : <Copy size={14} />}
      </button>
    </Box>
  )
}
