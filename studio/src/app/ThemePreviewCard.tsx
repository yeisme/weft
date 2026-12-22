import { Check } from 'lucide-react'
import type { StudioTheme } from '../state/ui'

export interface ThemePreviewCardProps {
  themeId: StudioTheme
  label: string
  selected: boolean
  onSelect: (theme: StudioTheme) => void
  onKeyDown?: (event: React.KeyboardEvent<HTMLButtonElement>) => void
  buttonRef?: (el: HTMLButtonElement | null) => void
}

export function ThemePreviewCard({
  themeId,
  label,
  selected,
  onSelect,
  onKeyDown,
  buttonRef,
}: ThemePreviewCardProps) {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      data-testid={`theme-option-${themeId}`}
      onClick={() => onSelect(themeId)}
      onKeyDown={onKeyDown}
      className={`group at-press ${selected ? 'at-stack' : ''} flex flex-col items-center gap-1.5 rounded-[var(--radius-control,10px)] p-1 text-center transition-colors duration-[var(--dur-micro)] cursor-pointer ${
        selected
          ? 'bg-[var(--bg-active)] text-[var(--ink)]'
          : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
      }`}
    >
      <span
        data-theme={themeId}
        className={`at-paper relative flex h-10 w-14 flex-col justify-between overflow-hidden rounded-[var(--radius-control-sm,8px)] border bg-[var(--bg-canvas)] p-1.5 shadow-2xs transition-shadow ${
          selected
            ? 'border-[var(--focus-ring)] ring-2 ring-[var(--focus-ring)]'
            : 'border-[var(--line-strong)]'
        }`}
      >
        <span className="flex items-center justify-between gap-1">
          <span className="h-1.5 w-3 rounded-[2px] bg-[var(--bg-rail)]" />
          <span className="h-2 w-2 rounded-full bg-[var(--signal)]" />
        </span>
        <span className="flex flex-col gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] p-1">
          <span className="h-1 w-7 rounded-full bg-[var(--ink)]" />
          <span className="h-1 w-4 rounded-full bg-[var(--ink-3)]" />
        </span>
        {selected && (
          <span
            aria-hidden="true"
            className="absolute right-1 bottom-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)]"
          >
            <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
          </span>
        )}
      </span>
      <span className="max-w-[60px] truncate text-[11px] leading-tight font-medium">
        {label}
      </span>
    </button>
  )
}
