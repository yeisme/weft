import type React from 'react'

export interface LeftRailNavRowProps {
  label: string
  count?: number
  active: boolean
  dropActive?: boolean
  icon: React.ReactNode
  onClick: () => void
  onDragOver?: (e: React.DragEvent) => void
  onDragLeave?: () => void
  onDrop?: (e: React.DragEvent) => void
}

export function LeftRailNavRow({
  label,
  count,
  active,
  dropActive,
  icon,
  onClick,
  onDragOver,
  onDragLeave,
  onDrop,
}: LeftRailNavRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`flex h-7 w-full items-center justify-between gap-2 rounded-[5px] px-2 text-left text-[12px] transition-colors cursor-pointer ${
        dropActive
          ? 'bg-[var(--signal-bg)] text-[var(--signal)] ring-1 ring-[var(--signal)]'
          : active
            ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
            : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className={active ? 'text-[var(--ink)]' : 'text-[var(--ink-3)]'}>{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      {count !== undefined && (
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
          {count.toLocaleString()}
        </span>
      )}
    </button>
  )
}
