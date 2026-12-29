import type { ChangeEventHandler, ReactNode } from 'react'
import { Check } from 'lucide-react'

export type CheckboxTone = 'accent' | 'signal'

export interface CheckboxProps {
  id?: string
  name?: string
  checked?: boolean
  defaultChecked?: boolean
  disabled?: boolean
  tone?: CheckboxTone
  label?: ReactNode
  description?: ReactNode
  ariaLabel?: string
  dataTestId?: string
  className?: string
  boxClassName?: string
  onChange?: ChangeEventHandler<HTMLInputElement>
  onCheckedChange?: (checked: boolean) => void
}

const TONE_BOX: Record<CheckboxTone, string> = {
  accent:
    'peer-checked:border-[var(--accent)] peer-checked:bg-[var(--accent)] peer-checked:text-[var(--accent-fg)]',
  signal:
    'peer-checked:border-[var(--signal)] peer-checked:bg-[var(--signal)] peer-checked:text-[var(--signal-fg)]',
}

/** The box with its tick. It stands right after an input that is a `peer`. */
export function CheckFace({ tone = 'accent', className = '' }: { tone?: CheckboxTone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[var(--radius-micro,4px)] border border-[var(--line-control)] bg-[var(--bg-surface)] text-transparent shadow-2xs transition-[background-color,border-color,color,box-shadow] duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:border-[var(--ink-2)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus-ring)] peer-focus-visible:shadow-[0_0_0_4px_var(--focus-halo)] peer-checked:[&>svg]:scale-100 peer-checked:[&>svg]:opacity-100 ${TONE_BOX[tone]} ${className}`.trim()}
    >
      <Check className="h-3 w-3 scale-75 opacity-0 transition-[transform,opacity] duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none" strokeWidth={2.75} />
    </span>
  )
}

export function Checkbox({
  id,
  name,
  checked,
  defaultChecked,
  disabled = false,
  tone = 'accent',
  label,
  description,
  ariaLabel,
  dataTestId,
  className = '',
  boxClassName = '',
  onChange,
  onCheckedChange,
}: CheckboxProps) {
  const handleChange: ChangeEventHandler<HTMLInputElement> = (e) => {
    onChange?.(e)
    onCheckedChange?.(e.target.checked)
  }

  return (
    <label
      className={`inline-flex min-h-11 items-center gap-2 select-none md:min-h-0 ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      } ${className}`.trim()}
    >
      <input
        id={id}
        name={name}
        type="checkbox"
        checked={checked}
        defaultChecked={defaultChecked}
        disabled={disabled}
        aria-label={ariaLabel}
        data-testid={dataTestId}
        onChange={handleChange}
        className="peer sr-only"
      />
      <CheckFace tone={tone} className={boxClassName} />
      {(label || description) && (
        <span className="min-w-0">
          {label && (
            <span className="block text-[13px] leading-5 text-[var(--ink)]">{label}</span>
          )}
          {description && (
            <span className="block text-[12px] leading-[18px] text-[var(--ink-3)]">
              {description}
            </span>
          )}
        </span>
      )}
    </label>
  )
}
