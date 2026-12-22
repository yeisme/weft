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
import { ChevronDown } from 'lucide-react'
import { useI18n } from '../../i18n'
import { CustomSelectMenu } from './CustomSelectMenu'
import {
  computeSelectMenuCoords,
  filterSelectOptions,
  findTypeAheadIndex,
  type MenuCoords,
} from './customSelectPosition'

export interface CustomSelectOption {
  value: string
  label: string
  description?: string
  badge?: string
  icon?: ReactNode
  dotColor?: string
  group?: string
  disabled?: boolean
}

export type CustomSelectVariant = 'well' | 'glass' | 'compact'
export type CustomSelectPlacement = 'bottom' | 'top'
export type CustomSelectSize = 'sm' | 'md' | 'lg'

export interface CustomSelectProps {
  value: string
  options: readonly CustomSelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  variant?: CustomSelectVariant
  size?: CustomSelectSize
  placement?: CustomSelectPlacement
  align?: 'left' | 'right'
  leadingIcon?: ReactNode
  searchable?: boolean
  searchPlaceholder?: string
  emptyLabel?: string
  className?: string
  menuClassName?: string
  id?: string
  ariaLabel?: string
  dataTestId?: string
  menuTestId?: string
}

const TRIGGER_VARIANT_CLASSES: Record<CustomSelectVariant, string> = {
  well: 'weft-field at-well h-8 rounded-[var(--radius-control,10px)] px-3 text-xs',
  glass:
    'at-press h-8 rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-glass-strong)] px-3 text-xs shadow-[var(--specular-top)] backdrop-blur-md transition-[border-color,background-color,box-shadow] duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:border-[var(--line-strong)] data-[open=true]:border-[var(--focus-ring)] data-[open=true]:ring-[3px] data-[open=true]:ring-[var(--focus-halo)]',
  compact: 'weft-field at-well h-7 rounded-[var(--radius-control-sm,8px)] px-2.5 text-[11px]',
}

const SIZE_HEIGHT_CLASSES: Record<CustomSelectSize, string> = {
  sm: '!h-7 !rounded-[var(--radius-control-sm,8px)] !px-2.5 !text-[11px]',
  md: '!h-8 !rounded-[var(--radius-control,10px)] !px-3 !text-xs',
  lg: '!h-9 !rounded-[var(--radius-control,10px)] !px-3 !text-xs',
}

export function CustomSelect({
  value,
  options,
  onChange,
  placeholder = '—',
  disabled = false,
  variant = 'well',
  size,
  placement = 'bottom',
  align = 'left',
  leadingIcon,
  searchable,
  searchPlaceholder,
  emptyLabel,
  className = '',
  menuClassName = '',
  id,
  ariaLabel,
  dataTestId,
  menuTestId,
}: CustomSelectProps) {
  const { locale } = useI18n()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef<Record<number, HTMLButtonElement | null>>({})
  const typeAheadRef = useRef<{ buffer: string; timer: ReturnType<typeof setTimeout> | null }>({
    buffer: '',
    timer: null,
  })
  const listboxId = useId()

  const showSearch = searchable ?? options.length >= 10
  const filteredOptions = useMemo(
    () => (showSearch && searchQuery.trim() ? filterSelectOptions(options, searchQuery) : options),
    [options, searchQuery, showSearch],
  )
  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  )
  const enabledIndices = useMemo(
    () => filteredOptions.map((o, idx) => (o.disabled ? -1 : idx)).filter((idx) => idx >= 0),
    [filteredOptions],
  )

  const updatePosition = useCallback(() => {
    const el = triggerRef.current
    if (!el || typeof window === 'undefined') return
    setMenuCoords(
      computeSelectMenuCoords({
        rect: el.getBoundingClientRect(),
        optionCount: filteredOptions.length,
        hasSearch: showSearch,
        placement,
        align,
        viewportW: window.innerWidth || 1024,
        viewportH: window.innerHeight || 768,
      }),
    )
  }, [align, filteredOptions.length, placement, showSearch])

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
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, open])

  useEffect(() => {
    const state = typeAheadRef.current
    return () => {
      if (state.timer) clearTimeout(state.timer)
    }
  }, [])

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false)
    setSearchQuery('')
    if (restoreFocus) triggerRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!containerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        closeMenu(false)
      }
    }
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeMenu(true)
      }
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onWindowKey, true)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onWindowKey, true)
    }
  }, [closeMenu, open])

  const openMenu = () => {
    if (disabled || options.length === 0) return
    setSearchQuery('')
    const currentIdx = options.findIndex((o) => o.value === value && !o.disabled)
    const firstEnabled = options.findIndex((o) => !o.disabled)
    setActiveIndex(currentIdx >= 0 ? currentIdx : firstEnabled >= 0 ? firstEnabled : 0)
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
    const opt = filteredOptions[idx]
    if (!opt || opt.disabled) return
    onChange(opt.value)
    closeMenu(true)
  }

  const handleNavigationKey = (e: React.KeyboardEvent, allowTypeAhead: boolean) => {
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
    } else if (e.key === 'Enter' || (allowTypeAhead && e.key === ' ')) {
      e.preventDefault()
      if (!open) openMenu()
      else selectIndex(activeIndex)
    } else if (e.key === 'Tab' && open) {
      closeMenu(false)
    } else if (allowTypeAhead && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const state = typeAheadRef.current
      if (state.timer) clearTimeout(state.timer)
      state.buffer += e.key
      state.timer = setTimeout(() => {
        state.buffer = ''
        state.timer = null
      }, 500)
      const matched = findTypeAheadIndex(filteredOptions, state.buffer, open ? activeIndex : -1)
      if (matched >= 0) {
        if (!open) setOpen(true)
        setActiveIndex(matched)
      }
    }
  }

  const resolvedSearchPlaceholder =
    searchPlaceholder ?? (locale === 'zh-CN' ? '筛选选项…' : 'Filter options…')
  const resolvedEmptyLabel =
    emptyLabel ?? (locale === 'zh-CN' ? '没有匹配的选项' : 'No matching options')

  const listboxNode = open ? (
    <CustomSelectMenu
      testId={menuTestId}
      listboxId={listboxId}
      ariaLabel={ariaLabel}
      menuRef={menuRef}
      optionRefs={optionRefs}
      menuCoords={menuCoords}
      menuClassName={menuClassName}
      showSearch={showSearch}
      searchQuery={searchQuery}
      searchPlaceholder={resolvedSearchPlaceholder}
      emptyLabel={resolvedEmptyLabel}
      value={value}
      activeIndex={activeIndex}
      options={filteredOptions}
      onSearchChange={(nextQ) => {
        setSearchQuery(nextQ)
        const nextFiltered = nextQ.trim() ? filterSelectOptions(options, nextQ) : options
        const first = nextFiltered.findIndex((o) => !o.disabled)
        setActiveIndex(first >= 0 ? first : 0)
      }}
      onSearchKeyDown={(e) => handleNavigationKey(e, false)}
      onHoverIndex={setActiveIndex}
      onSelectIndex={selectIndex}
    />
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
        data-open={open ? 'true' : undefined}
        data-testid={dataTestId}
        disabled={disabled}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={(e) => {
          if (!disabled) handleNavigationKey(e, true)
        }}
        className={`flex w-full items-center justify-between gap-2 text-left font-medium text-[var(--ink)] disabled:pointer-events-none disabled:opacity-45 cursor-pointer ${TRIGGER_VARIANT_CLASSES[variant]} ${size ? SIZE_HEIGHT_CLASSES[size] : ''}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {leadingIcon ? (
            <span className="shrink-0 text-[var(--ink-3)]">{leadingIcon}</span>
          ) : selectedOption?.dotColor ? (
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/10"
              style={{ backgroundColor: selectedOption.dotColor }}
            />
          ) : selectedOption?.icon ? (
            <span className="shrink-0 text-[var(--ink-3)]">{selectedOption.icon}</span>
          ) : null}
          <span className={`truncate ${selectedOption ? 'text-[var(--ink)]' : 'text-[var(--ink-3)]'}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none ${
            open ? 'rotate-180 text-[var(--ink)]' : ''
          }`}
        />
      </button>

      {listboxNode &&
        (typeof document !== 'undefined' ? createPortal(listboxNode, document.body) : listboxNode)}
    </div>
  )
}
