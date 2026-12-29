import type { DragEvent, MouseEvent, ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'

export interface RailRowProps {
  label: ReactNode
  icon: ReactNode
  count?: number
  /** Small pictures of what is inside, in front of the number. */
  thumbs?: ReactNode
  active?: boolean
  /** What is inside it is shown below it. */
  open?: boolean
  /** How far it stands in, for what is inside another one. */
  level?: 1 | 2
  spot?: 'into' | 'before' | 'after'
  testId?: string
  title?: string
  draggable?: boolean
  onClick: () => void
  onContextMenu?: (e: MouseEvent) => void
  onDragStart?: (e: DragEvent) => void
  onDragEnd?: () => void
  onDragOver?: (e: DragEvent) => void
  onDragLeave?: (e: DragEvent) => void
  onDrop?: (e: DragEvent) => void
}

/** One line of the side bar. The tone under the current one belongs to the marker that glides between them. */
export function RailRow({ label, icon, count, thumbs, active = false, open, level, spot, testId, ...rest }: RailRowProps) {
  return (
    <button type="button" className="weft-rail-row" data-testid={testId} aria-current={active ? 'page' : undefined} data-open={open || undefined} data-level={level} data-spot={spot} {...rest}>
      {icon}
      <span className="weft-rail-name">{label}</span>
      <span className="weft-rail-end">{thumbs}{Boolean(count) && <span className="weft-rail-count">{count!.toLocaleString()}</span>}</span>
    </button>
  )
}

export function RailHeading({ label, open, onToggle, children }: { label: string; open: boolean; onToggle: () => void; children?: ReactNode }) {
  return (
    <div className="weft-rail-heading">
      <button type="button" aria-expanded={open} onClick={onToggle}><span>{label}</span><ChevronRight aria-hidden="true" size={11} strokeWidth={2.2} /></button>
      {children}
    </div>
  )
}
