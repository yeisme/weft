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
  testId,
  className = '',
}: EmptyStateProps) {
  const keys = Array.isArray(shortcut) ? shortcut : shortcut ? [shortcut] : []
  const renderedAction =
    action === undefined || action === null ? null : isActionObject(action) ? (
      <Button
        size="sm"
        variant={action.variant ?? (variant === 'error' ? 'secondary' : 'primary')}
        onClick={action.onClick}
      >
        {action.label}
      </Button>
    ) : (
      action
    )

  if (variant === 'inline') {
    return (
      <div
        data-testid={testId}
        data-variant={variant}
        className={`flex items-center gap-3 px-3 py-2 text-left ${className}`}
      >
        {icon && (
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-well)] text-[var(--ink-3)]">
            {icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-[var(--ink)]">{title}</div>
          {body && <div className="text-[11px] text-[var(--ink-2)]">{body}</div>}
        </div>
        {renderedAction && <div className="shrink-0">{renderedAction}</div>}
      </div>
    )
  }

  const badgeTone =
    variant === 'error'
      ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
      : 'bg-[var(--bg-well)] text-[var(--ink-3)]'

  return (
    <div
      data-testid={testId}
      data-variant={variant}
      className={`flex flex-col items-center justify-center px-6 py-10 text-center ${className}`}
    >
      {icon && (
        <div
          className={`mb-3 flex h-10 w-10 items-center justify-center rounded-full ${badgeTone}`}
        >
          {icon}
        </div>
      )}
      <h3 className="text-[14px] font-semibold leading-snug text-[var(--ink)]">{title}</h3>
      {body && (
        <p className="mt-1.5 max-w-[320px] text-xs leading-relaxed text-[var(--ink-2)]">
          {body}
        </p>
      )}
      {(renderedAction || secondaryAction || keys.length > 0) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {renderedAction}
          {secondaryAction}
          {keys.length > 0 && (
            <span className="inline-flex items-center gap-0.5">
              {keys.map((k, idx) => (
                <kbd key={`${k}-${idx}`} className="weft-kbd">
                  {k}
                </kbd>
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
