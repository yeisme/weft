import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'

export interface ContextMenuItem {
  id: string
  label?: string
  icon?: ReactNode
  shortcut?: string
  danger?: boolean
  disabled?: boolean
  divider?: boolean
  checked?: boolean
  /** A row of colours instead of a line to press. `value` is the current one, undefined when they differ. */
  swatches?: { value: string | undefined; options: readonly { value: string; label: string }[]; onPick: (value: string) => void }
  /** Something to press on right in the line, such as five stars. It closes the menu itself. */
  row?: (close: () => void) => ReactNode
  onSelect?: () => void
}

export interface ContextMenuProps {
  open: boolean
  x: number
  y: number
  items: readonly ContextMenuItem[]
  onClose: () => void
  /** The button that opened the menu. A click on it is its own business. */
  anchorRef?: RefObject<HTMLElement | null>
  ariaLabel?: string
  testId?: string
}

export interface ContextMenuState<T = undefined> {
  open: boolean
  x: number
  y: number
  data: T | undefined
}

export function useContextMenu<T = undefined>() {
  const [state, setState] = useState<ContextMenuState<T>>({
    open: false,
    x: 0,
    y: 0,
    data: undefined,
  })

  const openMenu = useCallback((e: ReactMouseEvent, data?: T) => {
    e.preventDefault()
    e.stopPropagation()
    setState({ open: true, x: e.clientX, y: e.clientY, data })
  }, [])

  const openAt = useCallback((x: number, y: number, data?: T) => {
    setState({ open: true, x, y, data })
  }, [])

  const closeMenu = useCallback(() => {
    setState((prev) => (prev.open ? { ...prev, open: false } : prev))
  }, [])

  return { menu: state, openMenu, openAt, closeMenu }
}

const EDGE_MARGIN = 8

export function ContextMenu({
  open,
  x,
  y,
  items,
  onClose,
  anchorRef,
  ariaLabel = 'Context menu',
  testId = 'weft-context-menu',
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y })
  const [activeIdx, setActiveIdx] = useState<number>(-1)

  const actionableIndices = useMemo(
    () =>
      items
        .map((item, idx) => (item.divider || item.disabled || item.swatches || item.row ? -1 : idx))
        .filter((idx) => idx >= 0),
    [items],
  )

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return
    const el = menuRef.current
    const vw = window.innerWidth || 1280
    const vh = window.innerHeight || 800
    const rect = el?.getBoundingClientRect()
    const w = rect && rect.width > 0 ? rect.width : 220
    const h = rect && rect.height > 0 ? rect.height : Math.min(360, items.length * 32 + 12)
    const clampedLeft = Math.max(EDGE_MARGIN, Math.min(x, vw - w - EDGE_MARGIN))
    const clampedTop = Math.max(EDGE_MARGIN, Math.min(y, vh - h - EDGE_MARGIN))
    setPos({ left: clampedLeft, top: clampedTop })
    setActiveIdx(actionableIndices[0] ?? -1)
  }, [actionableIndices, items.length, open, x, y])

  useEffect(() => {
    if (!open) return

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (menuRef.current && !menuRef.current.contains(target) && !anchorRef?.current?.contains(target)) {
        onClose()
      }
    }
    const onResize = () => onClose()
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return
      }
      onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (actionableIndices.length === 0) return

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIdx((cur) => {
          const posIdx = actionableIndices.indexOf(cur)
          const next = posIdx < 0 ? 0 : (posIdx + 1) % actionableIndices.length
          return actionableIndices[next] ?? -1
        })
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIdx((cur) => {
          const posIdx = actionableIndices.indexOf(cur)
          const next =
            posIdx < 0
              ? actionableIndices.length - 1
              : (posIdx - 1 + actionableIndices.length) % actionableIndices.length
          return actionableIndices[next] ?? -1
        })
      } else if (e.key === 'Home') {
        e.preventDefault()
        setActiveIdx(actionableIndices[0] ?? -1)
      } else if (e.key === 'End') {
        e.preventDefault()
        setActiveIdx(actionableIndices[actionableIndices.length - 1] ?? -1)
      } else if (e.key === 'Enter' || e.key === ' ') {
        const current = items[activeIdx]
        if (current && !current.divider && !current.disabled) {
          e.preventDefault()
          e.stopPropagation()
          onClose()
          current.onSelect?.()
        }
      }
    }

    window.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [actionableIndices, activeIdx, anchorRef, items, onClose, open])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      data-testid={testId}
      data-popover-open="true"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: pos.left, top: pos.top }}
      className="weft-popover-enter weft-popover rounded-[var(--radius-card)] fixed z-[85] min-w-[208px] max-w-[280px] select-none overflow-hidden p-1.5"
    >
      {items.map((item, idx) => {
        if (item.divider) {
          return <div key={item.id} role="separator" className="my-1 h-px bg-[var(--line)]" />
        }
        if (item.swatches) {
          const { value, options, onPick } = item.swatches
          return (
            <div key={item.id} role="group" aria-label={item.label} data-testid={`context-menu-item-${item.id}`} className="flex min-h-9 items-center gap-0.5 px-1">
              {options.map((color) => (
                <button key={color.value || 'none'} type="button" role="menuitemradio" aria-checked={value === color.value} aria-label={color.label} title={color.label}
                  onClick={(e) => { e.stopPropagation(); onClose(); onPick(color.value) }}
                  className="weft-dot-pick" style={color.value ? { color: color.value } : undefined} data-plain={!color.value || undefined} />
              ))}
            </div>
          )
        }
        if (item.row) {
          return (
            <div key={item.id} role="group" aria-label={item.label} data-testid={`context-menu-item-${item.id}`} className="flex min-h-8 items-center gap-2.5 px-2.5 text-[13px] text-[var(--ink)] max-md:min-h-11">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--ink-2)]">{item.icon}</span>
              <span className="mr-auto">{item.label}</span>
              {item.row(onClose)}
            </div>
          )
        }
        const isActive = idx === activeIdx && !item.disabled
        return (
          <button
            key={item.id}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            data-testid={`context-menu-item-${item.id}`}
            disabled={item.disabled}
            onMouseEnter={() => {
              if (!item.disabled) setActiveIdx(idx)
            }}
            onClick={(e) => {
              e.stopPropagation()
              if (item.disabled) return
              onClose()
              item.onSelect?.()
            }}
            className={`flex min-h-8 w-full items-center justify-between gap-3 rounded-[8px] px-2.5 text-left text-[13px] disabled:pointer-events-none disabled:opacity-40 cursor-pointer max-md:min-h-11 ${
              item.danger
                ? isActive
                  ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                  : 'text-[var(--danger)] hover:bg-[var(--danger-bg)]'
                : isActive
                  ? 'bg-[var(--bg-hover)] text-[var(--ink)]'
                  : 'text-[var(--ink)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              {item.icon ? (
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center ${
                    item.danger ? 'text-[var(--danger)]' : 'text-[var(--ink-2)]'
                  }`}
                >
                  {item.icon}
                </span>
              ) : item.checked !== undefined ? (
                <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--signal)]">
                  {item.checked && <Check className="h-3.5 w-3.5" />}
                </span>
              ) : null}
              <span className="truncate">{item.label}</span>
            </span>
            {item.icon && item.checked && <Check className="h-4 w-4 shrink-0 text-[var(--signal)]" aria-hidden="true" />}
            {item.shortcut && (
              <kbd className="shrink-0 font-sans text-[12px] text-[var(--ink-3)] max-md:hidden">
                {item.shortcut}
              </kbd>
            )}
          </button>
        )
      })}
    </div>,
    document.body,
  )
}
