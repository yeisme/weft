import { isValidElement, type ReactNode } from 'react'
import { Button } from './Button'

export type EmptyStateVariant = 'region' | 'inline' | 'filtered' | 'first-run' | 'error'

export interface EmptyStateAction {
  label: string
  onClick: () => void
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
}

export interface EmptyStateProps {
  icon?: ReactNode
  title: string
  body?: string
  action?: ReactNode | EmptyStateAction
  secondaryAction?: ReactNode
  shortcut?: string | string[]
  variant?: EmptyStateVariant
  /** Fill the grid cell it sits in, so that two empty panes stand at the same height. */
  fill?: boolean
  testId?: string
  className?: string
}

function isActionObject(action: ReactNode | EmptyStateAction): action is EmptyStateAction {
  return (
    typeof action === 'object' &&
    action !== null &&
    !isValidElement(action) &&
    'label' in action &&
    'onClick' in action
  )
}

export function EmptyState({
  icon,
  title,
  body,
  action,
  secondaryAction,
  shortcut,
  variant = 'region',
  fill = false,
  testId,
  className = '',
}: EmptyStateProps) {
  const keys = Array.isArray(shortcut) ? shortcut : shortcut ? [shortcut] : []
  const renderedAction =
    action === undefined || action === null ? null : isActionObject(action) ? (
      <Button
        size="sm"
        variant={action.variant ?? 'secondary'}
        onClick={action.onClick}
      >
        {action.label}
      </Button>
    ) : (
      action
    )

  if (variant === 'inline') {
    return (
      <div data-testid={testId} data-variant={variant} className={`flex items-center gap-3 py-2.5 text-left ${className}`}>
        {icon && <span className="shrink-0 text-[var(--ink-3)]">{icon}</span>}
        <div className="min-w-0 flex-1">
          <div className="text-[13px] leading-5 font-medium text-[var(--ink)]">{title}</div>
          {body && <div className="text-[12px] leading-[18px] text-[var(--ink-3)]">{body}</div>}
        </div>
        {renderedAction && <div className="shrink-0">{renderedAction}</div>}
      </div>
    )
  }

  return (
    <div data-testid={testId} data-variant={variant}
      className={`mx-auto flex w-full flex-col items-center justify-center px-6 py-14 text-center ${fill ? 'h-full' : 'max-w-[460px]'} ${className}`}>
      {icon && <div className={`mb-3.5 flex items-center justify-center ${variant === 'error' ? 'text-[var(--danger)]' : 'text-[var(--ink-3)]'}`}>{icon}</div>}
      <h2 className="text-[16px] leading-6 font-semibold text-balance text-[var(--ink)]">{title}</h2>
      {body && <p className="mt-1 max-w-[380px] text-[13px] leading-[21px] text-pretty text-[var(--ink-2)]">{body}</p>}
      {(renderedAction || secondaryAction || keys.length > 0) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {renderedAction}
          {secondaryAction}
          {keys.length > 0 && <span className="inline-flex items-center gap-0.5">{keys.map((k, idx) => <kbd key={`${k}-${idx}`} className="weft-kbd">{k}</kbd>)}</span>}
        </div>
      )}
    </div>
  )
}
