import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const EDGE = 8
const GAP = 6

export interface PopoverProps {
  open: boolean
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  /** Opening one popover closes the others. This name is how it recognises itself. */
  name: string
  label: string
  align?: 'start' | 'end'
  side?: 'bottom' | 'top'
  width?: number
  role?: 'dialog' | 'menu' | 'listbox'
  testId?: string
  className?: string
  children: ReactNode
}

/** A sheet held at a button: placed inside the window, closed by Escape, a click elsewhere or another popover. */
export function Popover({
  open, anchorRef, onClose, name, label, align = 'end', side = 'bottom', width = 304, role = 'dialog', testId, className = 'p-3', children,
}: PopoverProps) {
  const panel = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState({ top: 56, left: EDGE, side, wide: width })
  // What it is now, before any listener hears of the next one: the effects of the one that opens may run before this one cleans up.
  const now = useRef({ open, onClose })
  useLayoutEffect(() => { now.current = { open, onClose } })

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const box = anchorRef.current?.getBoundingClientRect()
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 800
      const wide = Math.min(width, vw - EDGE * 2)
      const tall = panel.current?.offsetHeight ?? 0
      if (!box) return setAt({ top: 56, left: Math.max(EDGE, vw - wide - EDGE), side, wide })
      const below = box.bottom + GAP
      const above = box.top - GAP - tall
      const fitsBelow = below + tall <= vh - EDGE
      const up = side === 'top' ? above >= EDGE || !fitsBelow : !fitsBelow && above >= EDGE
      const left = align === 'end' ? box.right - wide : box.left
      setAt({
        top: Math.max(EDGE, Math.min(up ? above : below, vh - tall - EDGE)),
        left: Math.max(EDGE, Math.min(left, vw - wide - EDGE)),
        side: up ? 'top' : 'bottom',
        wide,
      })
    }
    place()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    if (panel.current) watch?.observe(panel.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, { capture: true, passive: true })
    return () => {
      watch?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, { capture: true })
    }
  }, [align, anchorRef, open, side, width])

  // What is marked to be used first gets the focus, so that Enter answers the sheet and not what lies behind it.
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('[autofocus]')?.focus({ preventScroll: true })
  }, [open])

  // Said once, when it opens. Said again with every change of the page, it would close the one that opens next.
  useEffect(() => {
    if (!open) return
    const close = () => now.current.onClose()
    window.dispatchEvent(new CustomEvent('weft:close-popovers', { detail: { except: name } }))
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element
      if (panel.current?.contains(target) || anchorRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('[data-weft-select-listbox="true"]')) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.stopPropagation()
      close()
      anchorRef.current?.focus()
    }
    const onOther = (e: Event) => {
      if (now.current.open && (e as CustomEvent<{ except?: string }>).detail?.except !== name) close()
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('weft:close-popovers', onOther)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('weft:close-popovers', onOther)
    }
  }, [anchorRef, name, open])

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div ref={panel} role={role} aria-label={label} data-testid={testId} data-popover-open="true" data-side={at.side}
      style={{ top: at.top, left: at.left, width: at.wide }}
      className={`weft-popover weft-popover-enter fixed z-[var(--z-popover)] max-h-[calc(100dvh-16px)] overflow-y-auto rounded-[var(--radius-card)] ${className}`}>
      {children}
    </div>,
    document.body,
  )
}
