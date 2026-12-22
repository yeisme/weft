import {
  forwardRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useI18n } from '../../i18n'

export type InputSize = 'sm' | 'md' | 'lg'

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: InputSize
  mono?: boolean
  invalid?: boolean
  leadingIcon?: ReactNode
  trailing?: ReactNode
  wrapperClassName?: string
}

const INPUT_SIZE_CLASSES: Record<InputSize, string> = {
  sm: 'h-7 rounded-[var(--radius-control-sm,8px)] text-[11px]',
  md: 'h-8 rounded-[var(--radius-control,10px)] text-xs',
  lg: 'h-9 rounded-[var(--radius-control,10px)] text-xs',
}

const INPUT_PAD_CLASSES: Record<InputSize, string> = {
  sm: 'px-2',
  md: 'px-2.5',
  lg: 'px-3',
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    size = 'md',
    mono = false,
    invalid = false,
    leadingIcon,
    trailing,
    className = '',
    wrapperClassName = '',
    disabled,
    ...rest
  },
  ref,
) {
  const monoClass = mono ? 'font-mono' : ''

  if (!leadingIcon && !trailing) {
    return (
      <input
        ref={ref}
        disabled={disabled}
        aria-invalid={invalid || rest['aria-invalid'] || undefined}
        className={`weft-field at-well w-full min-w-0 ${INPUT_SIZE_CLASSES[size]} ${INPUT_PAD_CLASSES[size]} ${monoClass} ${className}`.trim()}
        {...rest}
      />
    )
  }

  return (
    <div
      data-invalid={invalid ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      className={`weft-field at-well flex w-full min-w-0 items-center gap-1.5 ${INPUT_SIZE_CLASSES[size]} ${INPUT_PAD_CLASSES[size]} ${wrapperClassName}`.trim()}
    >
      {leadingIcon && (
        <span className="flex shrink-0 items-center text-[var(--ink-3)]" aria-hidden="true">
          {leadingIcon}
        </span>
      )}
      <input
        ref={ref}
        disabled={disabled}
        aria-invalid={invalid || rest['aria-invalid'] || undefined}
        className={`weft-bare-input h-full min-w-0 flex-1 bg-transparent text-inherit placeholder:text-[var(--ink-3)] placeholder:opacity-80 disabled:cursor-not-allowed ${monoClass} ${className}`.trim()}
        {...rest}
      />
      {trailing && <span className="flex shrink-0 items-center">{trailing}</span>}
    </div>
  )
})

export interface PasswordInputProps extends Omit<InputProps, 'type' | 'trailing'> {
  revealable?: boolean
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput({ revealable = true, disabled, ...rest }, ref) {
    const { locale } = useI18n()
    const [visible, setVisible] = useState(false)
    const label = visible
      ? locale === 'zh-CN'
        ? '隐藏密钥'
        : 'Hide secret'
      : locale === 'zh-CN'
        ? '显示密钥'
        : 'Show secret'

    return (
      <Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        disabled={disabled}
        trailing={
          revealable ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={label}
              aria-pressed={visible}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setVisible((v) => !v)}
              className="flex h-5 w-5 items-center justify-center rounded-[var(--radius-micro,4px)] text-[var(--ink-3)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
            >
              {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          ) : undefined
        }
        {...rest}
      />
    )
  },
)

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean
  invalid?: boolean
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { mono = false, invalid = false, className = '', ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || rest['aria-invalid'] || undefined}
      className={`weft-field at-well w-full min-w-0 rounded-[var(--radius-control,10px)] px-3 py-2 text-xs leading-relaxed ${mono ? 'font-mono' : ''} ${className}`.trim()}
      {...rest}
    />
  )
})

export interface FieldProps {
  label: ReactNode
  htmlFor?: string
  labelMeta?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  as?: 'label' | 'div'
  className?: string
  children: ReactNode
}

export function Field({
  label,
  htmlFor,
  labelMeta,
  hint,
  error,
  required = false,
  as,
  className = '',
  children,
}: FieldProps) {
  const mode = as ?? (htmlFor ? 'div' : 'label')
  const header = (
    <span className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-medium leading-tight text-[var(--ink-2)]">
        {label}
        {required && (
          <span className="ml-0.5 text-[var(--signal)]" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {labelMeta && <span className="truncate text-[10px] text-[var(--ink-3)]">{labelMeta}</span>}
    </span>
  )

  const footer = (
    <>
      {error ? (
        <span role="alert" className="text-[11px] leading-snug text-[var(--danger)]">
          {error}
        </span>
      ) : hint ? (
        <span className="text-[11px] leading-snug text-[var(--ink-3)]">{hint}</span>
      ) : null}
    </>
  )

  if (mode === 'div') {
    return (
      <div className={`grid min-w-0 gap-1.5 ${className}`.trim()}>
        {htmlFor ? (
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={htmlFor}
              className="text-[11px] font-medium leading-tight text-[var(--ink-2)]"
            >
              {label}
              {required && (
                <span className="ml-0.5 text-[var(--signal)]" aria-hidden="true">
                  *
                </span>
              )}
            </label>
            {labelMeta && (
              <span className="truncate text-[10px] text-[var(--ink-3)]">{labelMeta}</span>
            )}
          </div>
        ) : (
          header
        )}
        {children}
        {footer}
      </div>
    )
  }

  return (
    <label className={`grid min-w-0 gap-1.5 ${className}`.trim()}>
      {header}
      {children}
      {footer}
    </label>
  )
}
