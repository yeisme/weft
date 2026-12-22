import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import type { CSSProperties } from 'react'

const TOKEN_BUDGET_WARN = 3000

export function estimateContextTokens(text: string, entitiesCount: number): number {
  const charLoad = text.length + entitiesCount * 160
  return charLoad === 0 ? 0 : Math.max(1, Math.ceil(charLoad / 3.5))
}

export function ContextBudgetMeter({
  text,
  entitiesCount,
  className = '',
}: {
  text: string
  entitiesCount: number
  className?: string
}) {
  const t = useM20ShellAiT()
  if (text.length <= 400 && entitiesCount < 2) return null

  const tokens = estimateContextTokens(text, entitiesCount)
  const nearLimit = tokens >= TOKEN_BUDGET_WARN

  return (
    <div
      data-testid="context-budget-meter"
      style={{ '--budget-ratio': Math.min(1, tokens / TOKEN_BUDGET_WARN) } as CSSProperties}
      className={`at-well mt-1 flex items-center gap-2 font-mono text-[10px] tabular-nums ${
        nearLimit ? 'text-[var(--star)]' : 'text-[var(--ink-3)]'
      } ${className}`}
    >
      <span>{t('budgetChars', { count: text.length })}</span>
      <span>{t('budgetTokens', { tokens })}</span>
      {entitiesCount > 0 && <span>{t('budgetEntities', { count: entitiesCount })}</span>}
      {nearLimit && <span className="font-sans font-medium">{t('budgetNearLimit')}</span>}
    </div>
  )
}
