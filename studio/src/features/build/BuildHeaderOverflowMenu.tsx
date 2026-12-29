import { Fragment, forwardRef, useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Check, MoreHorizontal } from 'lucide-react'
import { Popover } from '../../components/ui/Popover'
import { Tooltip } from '../../components/ui/Tooltip'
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

/** A selectable mode row mirrored from the inline segmented track so phones can switch too. */
export interface OverflowModeOption<T extends string = string> {
  id: T
  label: string
  active: boolean
  onSelect: (id: T) => void
}

export interface OverflowAction {
  id: OverflowActionId
  label: string
  triggerId?: string
  icon: ReactNode
  /** Rendered at the trailing edge (e.g. a count). */
  trailing?: ReactNode
  /** A switch rather than a command: a check marks it while it is on. */
  checked?: boolean
  disabled?: boolean
  danger?: boolean
  onSelect: () => void
}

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
    <Tooltip label={label} side="bottom" disabled={rest['aria-expanded'] === true}>
      <button ref={ref} type="button" data-testid={testId} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick} className={`weft-icon-btn ${className}`} {...rest}>
        {children}
      </button>
    </Tooltip>
  )
})

const MENU_ITEMS = 'button[role^="menuitem"]:not(:disabled)'

function moveMenuFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return
  const { key, currentTarget } = event
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
  if (!horizontal && !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return
  const focused = document.activeElement
  const group = horizontal ? focused?.closest('[role="group"]') : currentTarget
  if (!group || !currentTarget.contains(group)) return
  const items = [...group.querySelectorAll<HTMLButtonElement>(MENU_ITEMS)]
  if (!items.length) return
  event.preventDefault()
  event.stopPropagation()
  const index = items.findIndex((item) => item === focused)
  const step = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1
  const next = key === 'Home' ? 0 : key === 'End' ? items.length - 1 : (index + step + items.length) % items.length
  items[next]?.focus()
}

/** Restore a lost focus without taking it from a field or sheet opened by the selected action. */
export function HeaderPopoverSurface({
  open, onClose, triggerRef, width = 236, ariaLabel, testId, role = 'menu', align = 'end', trigger, children,
}: {
  open: boolean
  onClose: () => void
  triggerRef: RefObject<HTMLButtonElement | null>
  width?: number
  ariaLabel: string
  testId: string
  role?: 'menu' | 'dialog'
  align?: 'start' | 'end'
  /** The trigger element; the parent owns `open` and wires `onClick` / `aria-expanded` itself. */
  trigger?: ReactNode
  children: ReactNode
}) {
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const panel = content.current
    if (!open || !panel || panel.contains(document.activeElement)) return
    const first = role === 'menu'
      ? panel.querySelector<HTMLButtonElement>('button[role="menuitemradio"][aria-checked="true"]:not(:disabled)') ?? panel.querySelector<HTMLButtonElement>(MENU_ITEMS)
      : panel.querySelector<HTMLButtonElement>('button:not(:disabled)')
    first?.focus({ preventScroll: true })
  }, [open, role])
  const wasOpen = useRef(open)
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body) triggerRef.current?.focus({ preventScroll: true })
    wasOpen.current = open
  }, [open, triggerRef])

  return (
    <>
      {trigger}
      <Popover open={open} anchorRef={triggerRef} onClose={onClose} name={testId} label={ariaLabel} role={role} align={align} width={width} testId={testId} className={role === 'menu' ? 'p-1.5' : 'p-3'}>
        <div ref={content} role="none" className="contents" onKeyDown={role === 'menu' ? moveMenuFocus : undefined}>
          {children}
        </div>
      </Popover>
    </>
  )
}

export function OverflowMenuItem({ action }: { action: OverflowAction }) {
  const toggle = action.checked !== undefined
  return (
    <button type="button" role={toggle ? 'menuitemcheckbox' : 'menuitem'} aria-checked={action.checked} data-testid={`build-overflow-${action.id}`} disabled={action.disabled} onClick={action.onSelect}
      className={`weft-menu-row ${action.danger ? '!text-[var(--danger)] [&>svg]:!text-current' : ''}`}>
      {action.icon}
      <span data-testid={action.triggerId} className="min-w-0 flex-1 truncate">{action.label}</span>
      {action.trailing}
      {action.checked && <Check size={15} className="!text-[var(--signal)]" />}
    </button>
  )
}

/**
 * Everything the row has no room for, in groups: what the page looks like, what can be done with the words, what they
 * can become. All writing modes stay reachable here regardless of the width of the header.
 */
export function BuildHeaderOverflowMenu<TMode extends string>({
  open, onOpenChange, triggerRef, groups, modes, modeGroupLabel,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  triggerRef: RefObject<HTMLButtonElement | null>
  groups: readonly OverflowAction[][]
  modes?: readonly OverflowModeOption<TMode>[]
  modeGroupLabel?: string
}) {
  const dt = useDocsT()
  const filled = groups.filter((group) => group.length > 0)
  return (
    <HeaderPopoverSurface open={open} onClose={() => onOpenChange(false)} triggerRef={triggerRef} width={276} ariaLabel={dt('headerMoreActions')} testId="build-more-popover"
      trigger={
        <HeaderIconBtn ref={triggerRef} testId="build-more-btn" label={dt('headerMoreActions')} aria-haspopup="menu" aria-expanded={open} onClick={() => onOpenChange(!open)}>
          <MoreHorizontal size={17} />
        </HeaderIconBtn>
      }>
      {modes && modes.length > 0 && (
        <div role="group" aria-label={modeGroupLabel} data-testid="build-overflow-modes" className="weft-seg mb-1.5 w-full">
          {modes.map((mode) => (
            <button key={mode.id} type="button" role="menuitemradio" data-testid={`build-overflow-mode-${mode.id}`} aria-checked={mode.active} className="!px-1.5"
              onClick={() => { onOpenChange(false); mode.onSelect(mode.id) }}>
              {mode.label}
            </button>
          ))}
        </div>
      )}
      {filled.map((group, i) => (
        <Fragment key={group[0].id}>
          {i > 0 && <hr className="mx-2 my-1.5 border-0 border-t border-[var(--line)]" />}
          {group.map((action) => <OverflowMenuItem key={action.id} action={action} />)}
        </Fragment>
      ))}
    </HeaderPopoverSurface>
  )
}
