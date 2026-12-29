import { useCallback, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu'
import { Popover } from '../ui/Popover'

const MENU_WIDTH = 208

/** Under a button and in line with it: at its left edge in the left half of the window, so that it does not hang over what lies beside the page. */
const under = (box: DOMRect) => ({ x: box.left < window.innerWidth / 2 ? box.left : box.right - MENU_WIDTH, y: box.bottom + 6 })

/** A menu held at a button. */
export function ToolMenu({ name, label, icon, text, items, testId, menuTestId, chevron = false }: {
  name: string
  /** What the button is called for whoever cannot see it. */
  label: string
  icon: ReactNode
  text?: string
  items: readonly ContextMenuItem[]
  testId?: string
  menuTestId?: string
  chevron?: boolean
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const toggle = () => {
    const box = button.current?.getBoundingClientRect()
    if (!at) window.dispatchEvent(new CustomEvent('weft:close-popovers', { detail: { except: name } }))
    setAt(at || !box ? null : under(box))
  }
  return (
    <>
      <button ref={button} type="button" data-testid={testId} aria-haspopup="menu" aria-expanded={Boolean(at)} aria-label={label} title={text ? undefined : label} onClick={toggle} className={text ? 'weft-tool' : 'weft-icon-btn'}>
        {icon}{text && <span>{text}</span>}{chevron && <ChevronDown className="h-3 w-3 opacity-60" />}
      </button>
      <ContextMenu open={Boolean(at)} x={at?.x ?? 0} y={at?.y ?? 0} items={items} onClose={() => setAt(null)} anchorRef={button} ariaLabel={label} testId={menuTestId} />
    </>
  )
}

export interface ViewOption<T extends string> {
  id: T
  label: string
  Icon: ComponentType<{ className?: string }>
}

/** Several ways to look at the same things. The button says which one it is. */
export function ViewMenu<T extends string>({ value, options, onChange, more = [], label, testId, menuTestId }: {
  value: T
  options: readonly ViewOption<T>[]
  onChange: (value: T) => void
  more?: readonly ContextMenuItem[]
  label: string
  testId?: string
  menuTestId?: string
}) {
  const now = options.find((option) => option.id === value) ?? options[0]
  return (
    <ToolMenu name="view" chevron label={`${label} · ${now.label}`} text={now.label} icon={<now.Icon className="h-4 w-4" />} testId={testId} menuTestId={menuTestId}
      items={[...options.map(({ id, label: name, Icon }) => ({ id, label: name, icon: <Icon className="h-4 w-4" />, checked: id === value, onSelect: () => onChange(id) })), ...more]} />
  )
}

/** A button of the line with a sheet of settings behind it. */
export function ToolSheet({ name, label, icon, count = 0, width = 288, testId, sheetTestId, children }: {
  name: string
  label: string
  icon: ReactNode
  /** How many of the settings are other than usual. */
  count?: number
  width?: number
  testId?: string
  sheetTestId?: string
  children: ReactNode
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <button ref={button} type="button" data-testid={testId} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((was) => !was)} className="weft-tool">
        {icon}<span>{label}</span>{count > 0 && <b>{count}</b>}
      </button>
      <Popover open={open} anchorRef={button} onClose={close} name={name} label={label} width={width} testId={sheetTestId} className="weft-rows">{children}</Popover>
    </>
  )
}

/** One setting in such a sheet: what it is, and the control for it. `tall` puts the control under the words. */
export function SheetRow({ label, tall = false, children }: { label: string; tall?: boolean; children: ReactNode }) {
  return <div className="weft-row" data-tall={tall || undefined}><span>{label}</span>{children}</div>
}
