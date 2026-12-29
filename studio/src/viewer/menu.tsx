import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export interface MenuItem {
  id: string
  label: string
  /** A second, quiet line under the name. */
  hint?: string
  /** Given for a choice among several; the chosen one carries the tick. */
  checked?: boolean
  onSelect: () => void
}

/**
 * A word or a sign in the bar with a sheet under it. The reader that goes along with a share carries its own, small one:
 * the menus of the Studio are dressed by its style tool, which is not here.
 */
export function Menu({ label, icon, text, items, testId, className = '', sheetClassName = '', children }: {
  label: string
  icon: ReactNode
  text?: string
  items?: MenuItem[]
  testId?: string
  className?: string
  sheetClassName?: string
  /** What lies in the sheet when it is not a list of choices. */
  children?: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const rows = () => Array.from(root.current?.querySelectorAll<HTMLElement>('.weft-share-sheet button') ?? [])
    ;(rows().find((row) => row.getAttribute('aria-checked') === 'true' || row.hasAttribute('aria-current')) ?? rows()[0])?.focus({ preventScroll: true })
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        // Back on the button first: Escape stays there, Tab goes on from there.
        button.current?.focus()
        setOpen(false)
        return
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const all = rows()
      const at = all.indexOf(document.activeElement as HTMLElement)
      const next = at < 0 ? (e.key === 'ArrowDown' ? 0 : all.length - 1) : (at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length
      all[next]?.focus()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  return (
    <div ref={root} className={`weft-share-menu ${className}`}>
      <button ref={button} type="button" className={text ? 'weft-tool' : 'weft-icon-btn'} data-testid={testId} aria-label={label} title={label}
        aria-haspopup={children ? 'dialog' : 'menu'} aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}
        {text && <span>{text}</span>}
      </button>
      {open && (
        <div role={children ? 'dialog' : 'menu'} aria-label={label} className={`weft-share-sheet ${sheetClassName}`}>
          {children?.(() => setOpen(false))}
          {items?.map((item) => (
            <button key={item.id} type="button" className="weft-menu-row" role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked}
              data-testid={testId ? `${testId}-${item.id}` : undefined}
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}>
              <span className="weft-share-row-words">
                <span>{item.label}</span>
                {item.hint && <span className="weft-share-row-hint">{item.hint}</span>}
              </span>
              {item.checked && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
