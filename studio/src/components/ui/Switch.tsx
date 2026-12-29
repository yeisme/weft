import type { ChangeEventHandler, ReactNode } from 'react'

export type SwitchSize = 'sm' | 'md'
export type SwitchTone = 'signal' | 'accent'
export type SwitchLayout = 'inline' | 'row'

export interface SwitchProps {
  id?: string
  name?: string
  checked?: boolean
  defaultChecked?: boolean
  disabled?: boolean
  size?: SwitchSize
  tone?: SwitchTone
  layout?: SwitchLayout
  label?: ReactNode
  description?: ReactNode
  ariaLabel?: string
  dataTestId?: string
  className?: string
  onChange?: ChangeEventHandler<HTMLInputElement>
  onCheckedChange?: (checked: boolean) => void
}

const TRACK_SIZE: Record<SwitchSize, string> = {
  sm: 'h-[18px] w-[32px] peer-checked:[&>span]:translate-x-[14px]',
  md: 'h-5 w-9 peer-checked:[&>span]:translate-x-4',
}

const THUMB_DIM: Record<SwitchSize, string> = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
}

const TONE_TRACK: Record<SwitchTone, string> = {
  signal:
    'peer-checked:border-[var(--signal)] peer-checked:bg-[var(--signal)] peer-checked:[&>span]:!bg-[var(--signal-fg)]',
  accent:
    'peer-checked:border-[var(--accent)] peer-checked:bg-[var(--accent)] peer-checked:[&>span]:!bg-[var(--accent-fg)]',
}

export function Switch({
  id,
  name,
  checked,
  defaultChecked,
  disabled = false,
  size = 'sm',
  tone = 'signal',
  layout = 'inline',
  label,
  description,
  ariaLabel,
  dataTestId,
  className = '',
  onChange,
  onCheckedChange,
}: SwitchProps) {
  const handleChange: ChangeEventHandler<HTMLInputElement> = (e) => {
    onChange?.(e)
    onCheckedChange?.(e.target.checked)
  }

  const track = (
    <span
      aria-hidden="true"
      className={`pointer-events-none relative inline-flex shrink-0 items-center rounded-full border border-transparent bg-[var(--switch-off)] p-px transition-colors duration-[var(--dur-micro)] ease-[var(--ease-spring)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus-ring)] peer-focus-visible:shadow-[0_0_0_4px_var(--focus-halo)] peer-disabled:opacity-45 ${TRACK_SIZE[size]} ${TONE_TRACK[tone]}`}
    >
      <span
        className={`weft-switch-thumb pointer-events-none block rounded-full transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none ${THUMB_DIM[size]}`}
      />
    </span>
  )

  // Give the native switch the whole label as its hit area, including the space around the track.
  const inputEl = (
    <input
      id={id}
      name={name}
      type="checkbox"
      role="switch"
      checked={checked}
      defaultChecked={defaultChecked}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-checked={checked}
      data-testid={dataTestId}
      onChange={handleChange}
      className="peer absolute inset-0 size-full cursor-[inherit] opacity-0"
    />
  )

  if (layout === 'row') {
    return (
      <label
        className={`relative flex min-h-11 items-center justify-between gap-4 py-2 ${
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
        } ${className}`.trim()}
      >
        <span className="min-w-0 flex-1">
          {label && (
            <span className="block text-[13px] leading-5 font-medium text-[var(--ink)]">
              {label}
            </span>
          )}
          {description && (
            <span className="block text-[12px] leading-[18px] text-[var(--ink-3)]">
              {description}
            </span>
          )}
        </span>
        {inputEl}
        {track}
      </label>
    )
  }

  return (
    <label
      className={`relative inline-flex min-h-11 items-center gap-2 select-none max-md:min-w-11 max-md:justify-center md:min-h-0 ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      } ${className}`.trim()}
    >
      {inputEl}
      {track}
      {(label || description) && (
        <span className="min-w-0">
          {label && <span className="block text-[13px] leading-5 font-medium text-[var(--ink)]">{label}</span>}
          {description && (
            <span className="block text-[12px] leading-[18px] text-[var(--ink-3)]">{description}</span>
          )}
        </span>
      )}
    </label>
  )
}
