import type { ButtonHTMLAttributes, ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'xs' | 'sm' | 'md'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  pill?: boolean
  children: ReactNode
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-xs hover:opacity-90',
  secondary:
    'bg-[var(--bg-surface)] text-[var(--ink)] border-[var(--line)] shadow-2xs hover:bg-[var(--bg-hover)] hover:border-[var(--line-strong)]',
  ghost:
    'bg-transparent text-[var(--ink-2)] border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]',
  danger:
    'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)] hover:opacity-90',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-6 px-2 text-[11px] gap-1',
  sm: 'h-7 px-2.5 text-xs gap-1.5',
  md: 'h-8 px-3.5 text-xs gap-1.5',
}

const RADIUS_CLASSES: Record<ButtonSize, string> = {
  xs: 'rounded-[8px]',
  sm: 'rounded-[9px]',
  md: 'rounded-[9px]',
}

export function Button({
  variant = 'secondary',
  size = 'sm',
  pill = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center border font-medium transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${pill ? 'rounded-full' : RADIUS_CLASSES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}
