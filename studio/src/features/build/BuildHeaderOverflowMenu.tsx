import { forwardRef, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Check, MoreHorizontal, X } from 'lucide-react'
import { useDocsT } from '../../i18n/m18DocsCopy'

export type OverflowActionId =
  | 'language'
  | 'typography'
  | 'assets'
  | 'sync'
  | 'toPrototype'
  | 'export'
  | 'exportModal'
  | 'find'
  | 'jumpTop'
  | 'jumpBottom'
  | 'format'
  | 'history'
  | 'summary'
  | 'skill'
  | 'monetize'
  | 'delete'

/** A selectable mode row mirrored from the inline (≥768px) segmented track so phones can switch too. */
export interface OverflowModeOption<T extends string = string> {
  id: T
  label: string
  active: boolean
  onSelect: (id: T) => void
}

export interface OverflowAction {
  id: OverflowActionId
  label: string
  icon: ReactNode
  /** Rendered at the trailing edge (e.g. a count or an "on" pill). */
  trailing?: ReactNode
  disabled?: boolean
  danger?: boolean
  onSelect: () => void
}

function calcAnchoredRect(el: HTMLElement | null, width: number, height: number) {
  if (!el || typeof el.getBoundingClientRect !== 'function' || typeof window === 'undefined') {
    return { top: 48, left: 24, width }
  }
  const rect = el.getBoundingClientRect()
  const clampedW = Math.min(width, Math.max(220, window.innerWidth - 24))
  const left = Math.max(12, Math.min(rect.right - clampedW, window.innerWidth - clampedW - 12))
  const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - height - 12))
  return { top, left, width: clampedW }
}

export const OVERFLOW_ITEM_CLASS =
  'flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer'

/** Borderless 28px icon trigger — the only chrome the single-row header allows. */
export const HEADER_ICON_BTN_CLASS =
  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] cursor-pointer'

export interface HeaderIconBtnProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'disabled'> {
  testId: string
  label: string
  onClick: () => void
  pressed?: boolean
  disabled?: boolean
  children: ReactNode
  className?: string
}

export const HeaderIconBtn = forwardRef<HTMLButtonElement, HeaderIconBtnProps>(function HeaderIconBtn(
  { testId, label, onClick, pressed, disabled, children, className = '', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      data-testid={testId}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`${HEADER_ICON_BTN_CLASS} ${pressed ? 'bg-[var(--bg-hover)] text-[var(--ink)]' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
})

/**
 * Anchored glass panel with outside-click + Esc dismissal, shared by the `⋯` overflow menu and
 * the `Aa` typography popover so both behave identically.
 *
 * `closeLayout="corner"` floats the `×` over the panel's top-right corner (fine for panels whose first
 * row leaves that corner free). `closeLayout="row"` reserves a tiny title row above the content, so a
 * full-width first row — the overflow menu's 2×2 mode grid — is never covered by the button.
 */
export function HeaderPopoverSurface({
  open,
  onClose,
  triggerRef,
  width = 236,
  height = 360,
  ariaLabel,
  testId,
  role = 'menu',
  closeLayout = 'corner',
  trigger,
  children,
}: {
  open: boolean
  onClose: () => void
  triggerRef: RefObject<HTMLButtonElement | null>
  width?: number
  height?: number
  ariaLabel: string
  testId: string
  role?: 'menu' | 'dialog'
  closeLayout?: 'corner' | 'row'
  /** The trigger element; the parent owns `open` and wires `onClick` / `aria-expanded` itself. */
  trigger: ReactNode
  children: ReactNode
}) {
  const dt = useDocsT()
  const panelRef = useRef<HTMLDivElement>(null)
  const [rect, setRect] = useState({ top: 48, left: 200, width })
  const wasOpen = useRef(open)

  // Measure once per open, in an effect, so no ref is read during render.
  useEffect(() => {
    if (!open) return
    setRect(calcAnchoredRect(triggerRef.current, width, height))
  }, [height, open, triggerRef, width])

  // Keyboard geometry: whichever way the panel was dismissed, focus goes back to the trigger.
  useEffect(() => {
    if (wasOpen.current && !open && typeof triggerRef.current?.focus === 'function') {
      triggerRef.current.focus()
    }
    wasOpen.current = open
  }, [open, triggerRef])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      const inTrigger =
        typeof triggerRef.current?.contains === 'function' && triggerRef.current.contains(target)
      const inPanel =
        typeof panelRef.current?.contains === 'function' && panelRef.current.contains(target)
      if (!inTrigger && !inPanel) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose, open, triggerRef])

  const closeButton = (
    <button
      type="button"
      data-testid={`${testId}-close`}
      onClick={onClose}
      aria-label={dt('headerClosePanel')}
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer ${
        closeLayout === 'corner' ? 'absolute top-1.5 right-1.5' : ''
      }`}
    >
      <X className="h-3 w-3" />
    </button>
  )

  const panel = open ? (
    <div
      ref={panelRef}
      role={role}
      aria-label={ariaLabel}
      data-testid={testId}
      style={{ top: rect.top, left: rect.left, width: rect.width }}
      className="weft-glass-float fixed z-[82] rounded-[12px] border border-[var(--line-strong)] p-1.5 text-xs shadow-[var(--shadow-float)]"
    >
      {closeLayout === 'row' && (
        <div data-testid={`${testId}-header`} className="mb-1 flex h-6 items-center justify-between gap-2 pr-0 pl-1.5">
          <span className="min-w-0 truncate text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">{ariaLabel}</span>
          {closeButton}
        </div>
      )}
      {children}
      {closeLayout === 'corner' && closeButton}
    </div>
  ) : null

  return (
    <>
      {trigger}
      {panel && typeof document !== 'undefined' ? createPortal(panel, document.body) : panel}
    </>
  )
}

export function OverflowMenuItem({ action }: { action: OverflowAction }) {
  return (
    <button
      type="button"
      role="menuitem"
      data-testid={`build-overflow-${action.id}`}
      disabled={action.disabled}
      onClick={action.onSelect}
      className={`${OVERFLOW_ITEM_CLASS} ${action.danger ? 'text-[var(--danger)] hover:bg-[var(--danger-bg)]' : ''}`}
    >
      <span className="text-[var(--ink-3)]">{action.icon}</span>
      <span className="min-w-0 flex-1 truncate">{action.label}</span>
      {action.trailing}
    </button>
  )
}

/**
 * #25 single-row header overflow (`⋯`). P1 (≥1280px) and P2 (≥1536px) actions stay mounted inline
 * but `hidden` on narrow viewports; this menu mirrors them so every control is always reachable.
 * `modes` (when provided) renders a compact segmented group at the top — the only way to switch
 * Live / Split / Source / Preview on `<768px`, where the inline pill is `hidden`.
 */
export function BuildHeaderOverflowMenu<TMode extends string>({
  open,
  onOpenChange,
  triggerRef,
  actions,
  modes,
  modeGroupLabel,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  triggerRef: RefObject<HTMLButtonElement | null>
  actions: OverflowAction[]
  modes?: readonly OverflowModeOption<TMode>[]
  modeGroupLabel?: string
}) {
  const dt = useDocsT()
  return (
    <HeaderPopoverSurface
      open={open}
      onClose={() => onOpenChange(false)}
      triggerRef={triggerRef}
      width={240}
      height={modes && modes.length > 0 ? 464 : 404}
      ariaLabel={dt('headerMoreActions')}
      testId="build-more-popover"
      closeLayout="row"
      trigger={
        <button
          ref={triggerRef}
          type="button"
          data-testid="build-more-btn"
          aria-label={dt('headerMoreActions')}
          title={dt('headerMoreActions')}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
          className={HEADER_ICON_BTN_CLASS}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      }
    >
      {modes && modes.length > 0 && (
        <div role="group" aria-label={modeGroupLabel} data-testid="build-overflow-modes" className="mb-1 rounded-[8px] bg-[var(--bg-well)] p-0.5">
          <div className="grid grid-cols-2 gap-0.5">
            {modes.map((mode) => (
              <button
                key={mode.id}
                type="button"
                role="menuitemradio"
                data-testid={`build-overflow-mode-${mode.id}`}
                aria-checked={mode.active}
                onClick={() => {
                  onOpenChange(false)
                  mode.onSelect(mode.id)
                }}
                className={`flex h-7 min-w-0 items-center justify-center gap-1 rounded-[var(--radius-control-sm)] px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                  mode.active ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-xs' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="truncate">{mode.label}</span>
                {mode.active && <Check className="h-3 w-3 shrink-0 text-[var(--signal)]" />}
              </button>
            ))}
          </div>
        </div>
      )}
      {actions.map((action) => (
        <OverflowMenuItem key={action.id} action={action} />
      ))}
    </HeaderPopoverSurface>
  )
}
