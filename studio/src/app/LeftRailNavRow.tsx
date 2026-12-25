import type React from 'react'
import { ChevronRight, Plus } from 'lucide-react'

export interface LeftRailSectionHeaderProps {
  label: string
  open: boolean
  onToggle: () => void
  addLabel?: string
  onAdd?: () => void
}

export function LeftRailSectionHeader({ label, open, onToggle, addLabel, onAdd }: LeftRailSectionHeaderProps) {
  return (
    <div className="weft-rail-heading">
      <button type="button" aria-expanded={open} onClick={onToggle}>
        <span>{label}</span>
        <ChevronRight aria-hidden="true" className="h-3 w-3" />
      </button>
      {onAdd && addLabel && (
        <button type="button" title={addLabel} aria-label={addLabel} onClick={onAdd} className="weft-icon-btn" data-size="sm">
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

export interface LeftRailNavRowProps {
  label: string
  count?: number
  active: boolean
  current?: boolean
  dropActive?: boolean
  icon: React.ReactNode
  testId?: string
  onClick: () => void
  onContextMenu?: (e: React.MouseEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDragLeave?: () => void
  onDrop?: (e: React.DragEvent) => void
}

/** One line of the sidebar. The ground of the current one belongs to the marker that glides between them. */
export function LeftRailNavRow({
  label, count, active, current = active, dropActive, icon, testId, onClick, onContextMenu, onDragOver, onDragLeave, onDrop,
}: LeftRailNavRowProps) {
  return (
    <button type="button" data-testid={testId} aria-current={current ? 'page' : undefined} data-active={active || undefined} data-drop-active={dropActive || undefined}
      onClick={onClick} onContextMenu={onContextMenu} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop} className="weft-rail-row">
      <span className="weft-rail-icon">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {Boolean(count) && <span className="weft-rail-count">{count!.toLocaleString()}</span>}
    </button>
  )
}
