import type { ButtonHTMLAttributes, ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'xs' | 'sm' | 'md'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  children: ReactNode
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent hover:opacity-90 active:scale-[0.98]',
  secondary:
    'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-transparent hover:bg-[var(--bg-hover)] active:scale-[0.98]',
  ghost:
    'bg-transparent text-[var(--text-secondary)] border-transparent hover:bg-[var(--bg-hover)]/75 hover:text-[var(--text-primary)]',
  danger:
    'bg-[var(--danger-bg)] text-[var(--danger)] border-transparent hover:opacity-90 active:scale-[0.98]',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-[11px] gap-1 rounded-full',
  sm: 'h-8 px-3.5 text-xs gap-1.5 rounded-full',
  md: 'h-9 px-4 text-xs gap-1.5 rounded-full',
}

export function Button({
  variant = 'secondary',
  size = 'sm',
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center border font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}
