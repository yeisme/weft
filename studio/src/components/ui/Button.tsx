import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'xs' | 'sm' | 'md' | 'touch'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  children: ReactNode
}

/** One filled button per screen; the rest are a line, a tint, or only words. */
const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'at-ink border-transparent',
  secondary: 'at-key',
  ghost:
    'bg-transparent text-[var(--ink-2)] border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:bg-[var(--bg-active)] aria-[pressed=true]:bg-[var(--bg-active)] aria-[pressed=true]:text-[var(--ink)]',
  danger: 'bg-[var(--danger-bg)] text-[var(--danger)] border-transparent hover:border-[var(--danger-border)] active:border-[var(--danger)]',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-[26px] px-2.5 text-[12px] gap-1',
  sm: 'h-8 px-3.5 text-[13px] gap-1.5',
  md: 'h-9 px-4 text-[13px] gap-1.5',
  touch: 'h-11 px-5 text-sm gap-2',
}

export function Button({
  variant = 'secondary',
  size = 'sm',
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
      className={`weft-button inline-flex items-center justify-center whitespace-nowrap rounded-full border font-medium disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}
