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
}

export function QuerySyntaxPopover({ onInsertExpr }: QuerySyntaxPopoverProps) {
  const { locale, t } = useI18n()

  return (
    <div
      data-testid="query-syntax-popover"
      data-popover-open="true"
      className="absolute left-1/2 top-full z-[75] mt-2 w-full max-w-md -translate-x-1/2 rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-3 text-xs shadow-[var(--shadow-float)]"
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
}
