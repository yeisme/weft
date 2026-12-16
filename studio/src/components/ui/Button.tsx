import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'xs' | 'sm' | 'md' | 'touch'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  pill?: boolean
  loading?: boolean
  children: ReactNode
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-[var(--shadow-card)] hover:opacity-92',
  secondary:
    'bg-[var(--bg-surface)] text-[var(--ink)] border-[var(--line-strong)]/80 shadow-[var(--specular-top),var(--shadow-card)] hover:bg-[var(--bg-elevated)] hover:border-[var(--line-control)] active:bg-[var(--bg-active)] aria-[pressed=true]:bg-[var(--bg-active)] aria-[pressed=true]:border-[var(--line-strong)]',
  ghost:
    'bg-transparent text-[var(--ink-2)] border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:bg-[var(--bg-active)] aria-[pressed=true]:bg-[var(--bg-active)] aria-[pressed=true]:text-[var(--ink)]',
  danger:
    'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)] hover:border-[var(--danger)]/50 hover:opacity-92',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-6 px-2 text-[11px] gap-1',
  sm: 'h-7 px-2.5 text-xs gap-1.5',
  md: 'h-8 px-3.5 text-xs gap-1.5',
  touch: 'h-11 px-4 text-sm gap-2',
}

const RADIUS_CLASSES: Record<ButtonSize, string> = {
  xs: 'rounded-[8px]',
  sm: 'rounded-[10px]',
  md: 'rounded-[10px]',
  touch: 'rounded-[12px]',
}

export function Button({
  variant = 'secondary',
  size = 'sm',
  pill = false,
  loading = false,
  disabled = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center border font-medium transition-[background-color,border-color,color,opacity,transform] duration-[var(--dur-micro)] ease-[var(--ease-spring)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${pill ? 'rounded-full' : RADIUS_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}
