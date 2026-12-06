import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export interface CustomSelectOption {
  value: string
  label: string
  description?: string
  badge?: string
  disabled?: boolean
}

export type CustomSelectVariant = 'well' | 'glass' | 'compact'
export type CustomSelectPlacement = 'bottom' | 'top'

interface CustomSelectProps {
  value: string
  options: readonly CustomSelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  variant?: CustomSelectVariant
  placement?: CustomSelectPlacement
  align?: 'left' | 'right'
  leadingIcon?: ReactNode
  className?: string
  menuClassName?: string
  id?: string
  ariaLabel?: string
  dataTestId?: string
}

const TRIGGER_VARIANT_CLASSES: Record<CustomSelectVariant, string> = {
  well: 'weft-well h-10 rounded-xl px-3.5 text-[13px] hover:bg-[var(--bg-hover)]/70',
  glass:
    'weft-glass h-9 rounded-full px-3.5 text-xs hover:bg-[var(--bg-hover)]/65 shadow-sm',
  compact:
    'weft-well h-8 rounded-lg px-2.5 text-xs hover:bg-[var(--bg-hover)]/70',
}

export function CustomSelect({
  value,
  options,
  onChange,
  placeholder = '—',
  disabled = false,
  variant = 'well',
  placement = 'bottom',
  align = 'left',
  leadingIcon,
  className = '',
  menuClassName = '',
  id,
  ariaLabel,
  dataTestId,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  )

  const enabledIndices = useMemo(
    () => options.map((o, idx) => (o.disabled ? -1 : idx)).filter((idx) => idx >= 0),
    [options],
  )

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onWindowKey)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onWindowKey)
    }
  }, [open])

  const openMenu = () => {
    if (disabled || options.length === 0) return
    const currentIdx = options.findIndex((o) => o.value === value && !o.disabled)
    setActiveIndex(currentIdx >= 0 ? currentIdx : enabledIndices[0] ?? 0)
    setOpen(true)
  }

  const moveHighlight = (delta: 1 | -1) => {
    if (enabledIndices.length === 0) return
    const pos = enabledIndices.indexOf(activeIndex)
    const nextPos =
      pos === -1
        ? 0
        : (pos + delta + enabledIndices.length) % enabledIndices.length
    setActiveIndex(enabledIndices[nextPos])
  }

  const selectIndex = (idx: number) => {
    const opt = options[idx]
    if (!opt || opt.disabled) return
    onChange(opt.value)
    setOpen(false)
  }

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) openMenu()
      else moveHighlight(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) openMenu()
      else moveHighlight(-1)
    } else if (e.key === 'Home' && open) {
      e.preventDefault()
      if (enabledIndices.length > 0) setActiveIndex(enabledIndices[0])
    } else if (e.key === 'End' && open) {
      e.preventDefault()
      if (enabledIndices.length > 0) {
        setActiveIndex(enabledIndices[enabledIndices.length - 1])
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (!open) openMenu()
      else selectIndex(activeIndex)
    } else if (e.key === 'Tab' && open) {
      setOpen(false)
    }
  }

  return (
    <div ref={containerRef} className={`relative inline-block min-w-0 ${className}`}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        data-testid={dataTestId}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`flex w-full items-center justify-between gap-2 text-left font-medium text-[var(--text-primary)] transition-all duration-150 disabled:pointer-events-none disabled:opacity-45 cursor-pointer ${TRIGGER_VARIANT_CLASSES[variant]}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {leadingIcon && <span className="shrink-0 text-[var(--text-muted)]">{leadingIcon}</span>}
          <span
            className={`truncate ${
              selectedOption ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`weft-glass weft-float absolute z-50 min-w-full max-w-[320px] overflow-hidden rounded-2xl p-1.5 ${
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${align === 'right' ? 'right-0' : 'left-0'} ${menuClassName}`}
        >
          <div className="max-h-64 overflow-y-auto space-y-0.5">
            {options.map((opt, idx) => {
              const isSelected = opt.value === value
              const isActive = idx === activeIndex
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onMouseEnter={() => {
                    if (!opt.disabled) setActiveIndex(idx)
                  }}
                  onClick={() => selectIndex(idx)}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition-colors disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                      : isActive
                        ? 'bg-[var(--bg-hover)]/80 text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{opt.label}</div>
                    {opt.description && (
                      <div className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                        {opt.description}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {opt.badge && (
                      <span className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                        {opt.badge}
                      </span>
                    )}
                    {isSelected && <Check className="h-3.5 w-3.5 text-[var(--text-primary)]" />}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
