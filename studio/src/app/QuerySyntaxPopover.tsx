import { useLayoutEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { SYNTAX_EXAMPLES } from '../features/vault/querySyntax'
import { useI18n } from '../i18n'

const QUICK_OPERATORS = [
  'tag:',
  'stage:spark',
  'stage:monetized',
  'rating:>=4',
  '-has:tag',
  'type:image',
  'source:ai_chat',
  'added:7d',
] as const

interface QuerySyntaxPopoverProps {
  onInsertExpr: (expr: string, keepOpen?: boolean) => void
  anchorRef?: RefObject<HTMLElement | null>
  popoverRef?: RefObject<HTMLDivElement | null>
}

export function QuerySyntaxPopover({ onInsertExpr, anchorRef, popoverRef }: QuerySyntaxPopoverProps) {
  const { locale, t } = useI18n()
  const [coords, setCoords] = useState({ top: 56, left: 24, width: 448 })

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return
    const updatePosition = () => {
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 800
      const width = Math.min(448, Math.max(240, vw - 16))
      const rect = anchorRef?.current?.getBoundingClientRect()
      if (!rect) {
        setCoords({ top: 56, left: Math.max(8, (vw - width) / 2), width })
        return
      }
      const idealLeft = rect.left + rect.width / 2 - width / 2
      const left = Math.max(8, Math.min(idealLeft, vw - width - 8))
      const top = Math.max(8, Math.min(rect.bottom + 8, vh - 120))
      setCoords({ top, left, width })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, { capture: true, passive: true })
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, { capture: true })
    }
  }, [anchorRef])

  const popoverNode = (
    <div
      ref={popoverRef}
      data-testid="query-syntax-popover"
      data-popover-open="true"
      style={{ top: coords.top, left: coords.left, width: coords.width }}
      className="fixed z-[var(--z-popover)] max-h-[calc(100vh-16px)] overflow-y-auto rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-3 text-xs shadow-[var(--shadow-float)]"
    >
      <div className="mb-1 font-semibold text-[var(--ink)]">{t('query.syntaxTitle')}</div>
      <p className="mb-2 text-[11px] text-[var(--ink-2)]">{t('query.syntaxHint')}</p>

      {/* Clickable Quick-Insert Operator Chips */}
      <div className="mb-2.5 flex flex-wrap gap-1 border-b border-[var(--line)] pb-2.5">
        {QUICK_OPERATORS.map((op) => (
          <button
            key={op}
            type="button"
            data-testid={`syntax-chip-${op}`}
            onClick={() => onInsertExpr(op, op.endsWith(':'))}
            className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)] transition-colors hover:border-[var(--signal-border)] hover:bg-[var(--signal-bg)] cursor-pointer"
          >
            +{op}
          </button>
        ))}
      </div>

      <div className="space-y-1">
        {SYNTAX_EXAMPLES.map((item) => (
          <button
            key={item.expr}
            type="button"
            onClick={() => onInsertExpr(item.expr, false)}
            className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2 py-1 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <code className="font-mono text-[11px] text-[var(--signal)]">{item.expr}</code>
            <span className="text-[11px] text-[var(--ink-2)]">
              {locale === 'zh-CN' ? item.descZh : item.descEn}
            </span>
          </button>
        ))}
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode
}
