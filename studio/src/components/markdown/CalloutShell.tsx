import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'

export type CalloutTone = 'note' | 'tip' | 'warn' | 'info' | 'important' | 'caution' | 'quote' | 'warning'

/** Soft tinted background + accent ink per tone; tokens come from the M18 five-theme table. */
const TONE_STYLE: Record<CalloutTone, { bg: string; fg: string }> = {
  note: { bg: 'var(--signal-bg)', fg: 'var(--signal)' },
  info: { bg: 'var(--signal-bg)', fg: 'var(--signal)' },
  tip: { bg: 'var(--ok-bg)', fg: 'var(--ok)' },
  warn: { bg: 'var(--star-bg)', fg: 'var(--star)' },
  warning: { bg: 'var(--star-bg)', fg: 'var(--star)' },
  caution: { bg: 'var(--danger-bg)', fg: 'var(--danger)' },
  important: { bg: 'var(--danger-bg)', fg: 'var(--danger)' },
  quote: { bg: 'var(--bg-well)', fg: 'var(--ink-2)' },
}

/**
 * Animated `grid-template-rows: 0fr → 1fr` collapse (260ms `--dur-drawer`). The body wrapper is
 * `min-h-0 overflow-hidden` so the row can collapse fully; reduced motion drops the transition.
 * Kept as a utility string so both the `<details>` and the `<div>` flavours share one recipe.
 */
const COLLAPSE_BODY_CLASS =
  'grid grid-rows-[0fr] transition-[grid-template-rows] duration-[var(--dur-drawer)] ease-[var(--ease-spring)] group-open:grid-rows-[1fr] motion-reduce:transition-none'

export const CALLOUT_COLLAPSE_CSS = `
@keyframes weft-callout-strip { from { transform: scaleY(0.2); opacity: 0 } to { transform: scaleY(1); opacity: 1 } }
.weft-callout-shell { animation: weft-callout-strip var(--dur-drawer) var(--ease-spring) both; transform-origin: top }
@media (prefers-reduced-motion: reduce) { .weft-callout-shell { animation: none } }
`.trim()

export interface CalloutShellProps {
  tone: CalloutTone
  /** `null` → static callout. `'open' | 'closed'` → collapsible `<details>` (existing test contract). */
  fold: 'open' | 'closed' | null
  testId: string
  label: ReactNode
  icon?: ReactNode
  /** Right-aligned extra in the header (e.g. a "label" pill); chevron is added automatically when collapsible. */
  headerExtra?: ReactNode
  body: ReactNode
  /** Inner padding for the body; header padding is fixed to keep a stable tap target. */
  bodyClassName?: string
  className?: string
}

/**
 * A remark set apart from the text: a tint of its tone and a label with its sign, nothing drawn around it. One shell for
 * `:::note|tip|warn` and `> [!kind]±`; the collapsible kind opens with a height animation.
 */
export function CalloutShell({
  tone,
  fold,
  testId,
  label,
  icon,
  headerExtra,
  body,
  bodyClassName = '',
  className = '',
}: CalloutShellProps) {
  const { t } = useI18n()
  const dt = useDocsT()
  const style = TONE_STYLE[tone]
  const collapsible = fold !== null
  const header = (
    <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px] leading-5 font-semibold" style={{ color: style.fg }}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {headerExtra}
      {collapsible && (
        <ChevronRight
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 transition-transform duration-[var(--dur-popover)] group-open:rotate-90 motion-reduce:transition-none"
        />
      )}
    </span>
  )

  const tint = { backgroundColor: `color-mix(in oklab, ${style.bg} 80%, var(--bg-surface))` }

  if (!collapsible) {
    return (
      <div data-testid={testId} data-tone={tone} className={`weft-callout-shell weft-callout ${className}`} style={tint}>
        {header}
        <div className={`weft-callout-body ${bodyClassName}`}>{body}</div>
      </div>
    )
  }

  return (
    <details open={fold === 'open'} data-testid={testId} data-collapsible="true" data-tone={tone} className={`weft-callout-shell weft-callout group ${className}`} style={tint}>
      <summary title={t('mdx.calloutToggle')} aria-expanded={fold === 'open'} onClick={(e) => e.stopPropagation()} className="flex cursor-pointer list-none items-center select-none [&::-webkit-details-marker]:hidden">
        {header}
        <span className="sr-only">{fold === 'open' ? dt('calloutCollapse') : dt('calloutExpand')}</span>
      </summary>
      <div className={COLLAPSE_BODY_CLASS}>
        <div className={`weft-callout-body min-h-0 overflow-hidden ${bodyClassName}`}>{body}</div>
      </div>
    </details>
  )
}
