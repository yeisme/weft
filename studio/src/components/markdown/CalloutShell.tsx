import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'

export type CalloutTone = 'note' | 'tip' | 'warn' | 'info' | 'important' | 'caution' | 'quote' | 'warning'

/** Soft tinted background + accent ink per tone; tokens come from the M18 five-theme table. */
const TONE_STYLE: Record<CalloutTone, { bg: string; fg: string }> = {
  note: { bg: 'var(--signal-bg)', fg: 'var(--signal-fg)' },
  info: { bg: 'var(--signal-bg)', fg: 'var(--signal-fg)' },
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
 * #30 Callout 2.0 — one shell for `:::note|tip|warn` and `> [!kind]±`. Soft tinted accent strip
 * on the left, tinted label row, and a smooth height animation for the collapsible flavour.
 */
export function CalloutShell({
  tone,
  fold,
  testId,
  label,
  icon,
  headerExtra,
  body,
  bodyClassName = 'px-3 pb-2.5',
  className = '',
}: CalloutShellProps) {
  const { t } = useI18n()
  const dt = useDocsT()
  const style = TONE_STYLE[tone]
  const collapsible = fold !== null
  const header = (
    <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold tracking-wide" style={{ color: style.fg }}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {headerExtra}
      {collapsible && (
        <ChevronRight
          aria-hidden="true"
          className="h-3 w-3 shrink-0 transition-transform duration-[var(--dur-popover)] group-open:rotate-90 motion-reduce:transition-none"
        />
      )}
    </span>
  )

  if (!collapsible) {
    return (
      <div
        data-testid={testId}
        className={`weft-callout-shell at-paper at-fold relative my-1.5 overflow-hidden rounded-[10px] border border-[var(--line)] p-3 pl-4 text-xs leading-relaxed shadow-[var(--shadow-card)] ${className}`}
        style={{ backgroundColor: `color-mix(in oklab, ${style.bg} 70%, var(--bg-surface))` }}
      >
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px]" style={{ backgroundColor: style.fg }} />
        <div className="mb-1">{header}</div>
        <div className="text-[var(--ink)]">{body}</div>
      </div>
    )
  }

  return (
    <details
      open={fold === 'open'}
      data-testid={testId}
      data-collapsible="true"
      data-tone={tone}
      className={`weft-callout-shell at-paper at-fold group relative my-1.5 overflow-hidden rounded-[10px] border border-[var(--line)] text-xs leading-relaxed shadow-[var(--shadow-card)] ${className}`}
      style={{ backgroundColor: `color-mix(in oklab, ${style.bg} 70%, var(--bg-surface))` }}
    >
      <summary
        title={t('mdx.calloutToggle')}
        aria-expanded={fold === 'open'}
        onClick={(e) => e.stopPropagation()}
        className="flex cursor-pointer list-none items-center p-2.5 pl-4 select-none [&::-webkit-details-marker]:hidden"
      >
        {header}
        <span className="sr-only">{fold === 'open' ? dt('calloutCollapse') : dt('calloutExpand')}</span>
      </summary>
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px]" style={{ backgroundColor: style.fg }} />
      <div className={COLLAPSE_BODY_CLASS}>
        <div className={`min-h-0 overflow-hidden text-[var(--ink)] [&>p:first-child]:mt-0 [&>p:last-child]:mb-0 ${bodyClassName}`}>
          {body}
        </div>
      </div>
    </details>
  )
}
