import type React from 'react'
import { ArrowRight, ChevronDown, ChevronRight, Plus } from 'lucide-react'

export interface LeftRailSectionHeaderProps {
  label: string
  open: boolean
  onToggle: () => void
  addLabel?: string
  onAdd?: () => void
}

export function LeftRailSectionHeader({
  label,
  open,
  onToggle,
  addLabel,
  onAdd,
}: LeftRailSectionHeaderProps) {
  return (
    <div className="mb-1 flex items-center justify-between px-2">
      <button
        type="button"
        onClick={onToggle}
        className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--ink-2)] cursor-pointer"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <span>{label}</span>
      </button>
      {onAdd && addLabel && (
        <button
          type="button"
          title={addLabel}
          aria-label={addLabel}
          onClick={onAdd}
          className="rounded-[5px] p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <Plus className="h-3 w-3" />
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

export function LeftRailNavRow({
  label,
  count,
  active,
  current = active,
  dropActive,
  icon,
  testId,
  onClick,
  onContextMenu,
  onDragOver,
  onDragLeave,
  onDrop,
}: LeftRailNavRowProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-current={current ? 'page' : undefined}
      data-drop-active={dropActive || undefined}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`weft-rail-row flex h-[30px] w-full items-center justify-between gap-2 rounded-[var(--radius-control,10px)] border px-2.5 text-left text-[12px] cursor-pointer ${
        dropActive
          ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)] ring-1 ring-[var(--signal)]'
          : active
            ? 'border-[var(--line)] bg-[var(--bg-surface)] font-medium text-[var(--ink)] shadow-[var(--shadow-card)]'
            : 'border-transparent text-[var(--ink-2)]'
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className={active ? 'text-[var(--ink)]' : 'text-[var(--ink-3)]'}>{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      <span className="flex shrink-0 items-center">
        <ArrowRight aria-hidden="true" className="weft-rail-arrow" size={12} />
        {count !== undefined && (
          <span
            className={`shrink-0 rounded-full px-1.5 py-px font-mono text-[10px] tabular-nums ${
              active ? 'bg-[var(--bg-well)] text-[var(--ink-2)]' : 'text-[var(--ink-3)]'
            }`}
          >
            {count.toLocaleString()}
          </span>
        )}
      </span>
    </button>
  )
}
