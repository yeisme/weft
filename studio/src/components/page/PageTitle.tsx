import type { ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../ui/ContextMenu'

/** One step of the way back up. */
export interface PlaceStep {
  id: string
  label: string
  onClick: () => void
}

export interface PageTitleProps {
  name: ReactNode
  icon?: ReactNode
  /** How much there is of what the page shows. */
  count?: number
  way?: readonly PlaceStep[]
  /** Everything that can be done with the place itself. */
  menu?: readonly ContextMenuItem[]
  menuLabel?: string
}

/** Where you are, said once: the way down, the name with what can be done to it, and how much is there. */
export function PageTitle({ name, icon, count, way = [], menu = [], menuLabel }: PageTitleProps) {
  const ctx = useContextMenu()
  const inside = <>{icon}<span className="weft-place-name">{name}</span></>
  return (
    <h1 className="weft-place" data-testid="page-title">
      {way.length > 0 && (
        <span className="weft-place-way">
          {way.map((step) => (
            <span key={step.id} className="weft-place-step">
              <button type="button" data-testid={`page-step-${step.id}`} onClick={step.onClick}>{step.label}</button>
              <ChevronRight size={12} strokeWidth={2.2} aria-hidden="true" />
            </span>
          ))}
        </span>
      )}
      {menu.length > 0 ? (
        <button type="button" className="weft-place-here" data-testid="page-title-menu" aria-haspopup="menu" aria-expanded={ctx.menu.open}
          onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); ctx.openAt(box.left, box.bottom + 5) }}>
          {inside}
          <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : way.length > 0 || icon ? <span className="weft-place-here" data-still>{inside}</span> : inside}
      {Boolean(count) && <small>{count!.toLocaleString()}</small>}
      {menu.length > 0 && <ContextMenu open={ctx.menu.open} x={ctx.menu.x} y={ctx.menu.y} items={menu} onClose={ctx.closeMenu} ariaLabel={menuLabel} testId="page-title-menu-items" />}
    </h1>
  )
}
