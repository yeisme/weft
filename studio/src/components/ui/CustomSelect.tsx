import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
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
  well: 'h-8 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs hover:border-[var(--line-strong)]',
  glass:
    'h-7 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs hover:border-[var(--line-strong)]',
  compact:
    'h-7 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] hover:border-[var(--line-strong)]',
}

interface MenuCoords {
  top?: number
  bottom?: number
  left: number
  minWidth: number
  maxHeight: number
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
  const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  )

  const enabledIndices = useMemo(
    () => options.map((o, idx) => (o.disabled ? -1 : idx)).filter((idx) => idx >= 0),
    [options],
  )

  const updatePosition = useCallback(() => {
    const el = triggerRef.current
    if (!el || typeof window === 'undefined') return
    const rect = el.getBoundingClientRect()
    const viewportW = window.innerWidth || 1024
    const viewportH = window.innerHeight || 768
    const margin = 8
    const gap = 6
    const estHeight = Math.min(248, options.length * 34 + 12)
    const spaceBelow = viewportH - rect.bottom - margin - gap
    const spaceAbove = rect.top - margin - gap
    const openTop =
      placement === 'top'
        ? spaceAbove >= estHeight || spaceAbove >= spaceBelow
        : spaceBelow < estHeight && spaceAbove > spaceBelow
    const minWidth = rect.width > 0 ? rect.width : 140
    const boxWidth = Math.min(Math.max(minWidth, 160), Math.min(300, viewportW - margin * 2))
    const rawLeft = align === 'right' ? rect.right - boxWidth : rect.left
    const left = Math.max(margin, Math.min(rawLeft, viewportW - boxWidth - margin))

    if (openTop) {
      setMenuCoords({
        bottom: Math.max(margin, viewportH - rect.top + gap),
        left,
        minWidth,
        maxHeight: Math.max(120, Math.min(240, spaceAbove)),
      })
    } else {
      setMenuCoords({
        top: Math.max(margin, rect.bottom + gap),
        left,
        minWidth,
        maxHeight: Math.max(120, Math.min(240, spaceBelow)),
      })
    }
  }, [align, options.length, placement])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    const onScrollOrResize = () => updatePosition()
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        !containerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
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
    window.addEventListener('keydown', onWindowKey, true)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onWindowKey, true)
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
      pos === -1 ? 0 : (pos + delta + enabledIndices.length) % enabledIndices.length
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
      if (enabledIndices.length > 0) setActiveIndex(enabledIndices[enabledIndices.length - 1])
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (!open) openMenu()
      else selectIndex(activeIndex)
    } else if (e.key === 'Tab' && open) {
      setOpen(false)
    }
  }

  const listboxNode = open ? (
    <div
      ref={menuRef}
      id={listboxId}
      role="listbox"
      aria-label={ariaLabel}
      data-weft-select-listbox="true"
      onMouseDown={(e) => e.stopPropagation()}
      style={
        menuCoords
          ? {
              position: 'fixed',
              top: menuCoords.top,
              bottom: menuCoords.bottom,
              left: menuCoords.left,
              minWidth: menuCoords.minWidth,
            }
          : { position: 'fixed', top: 0, left: 0, minWidth: 160 }
      }
      className={`weft-popover z-[var(--z-nested-popover)] max-w-[300px] overflow-hidden rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-float)] ${menuClassName}`}
    >
      <div
        style={menuCoords ? { maxHeight: menuCoords.maxHeight } : undefined}
        className="max-h-60 overflow-y-auto space-y-0.5"
      >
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
              className={`flex w-full items-center justify-between gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-xs transition-colors disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${
                isSelected
                  ? 'bg-[var(--bg-active)] text-[var(--ink)] font-medium'
                  : isActive
                    ? 'bg-[var(--bg-hover)] text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate">{opt.label}</div>
                {opt.description && (
                  <div className="mt-0.5 truncate text-[10px] text-[var(--ink-3)]">
                    {opt.description}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {opt.badge && (
                  <span className="rounded-[4px] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-3)]">
                    {opt.badge}
                  </span>
                )}
                {isSelected && <Check className="h-3.5 w-3.5 text-[var(--ink)]" />}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  ) : null

  return (
    <div ref={containerRef} className={`relative inline-block min-w-0 ${className}`}>
      <button
        ref={triggerRef}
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
        className={`flex w-full items-center justify-between gap-2 text-left font-medium text-[var(--ink)] transition-colors duration-100 disabled:pointer-events-none disabled:opacity-45 cursor-pointer ${TRIGGER_VARIANT_CLASSES[variant]}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {leadingIcon && <span className="shrink-0 text-[var(--ink-3)]">{leadingIcon}</span>}
          <span className={`truncate ${selectedOption ? 'text-[var(--ink)]' : 'text-[var(--ink-3)]'}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform duration-100 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {listboxNode && (typeof document !== 'undefined' ? createPortal(listboxNode, document.body) : listboxNode)}
    </div>
  )
}
