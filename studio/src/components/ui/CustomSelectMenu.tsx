import type { KeyboardEvent, MutableRefObject, RefObject } from 'react'
import { Check, Search } from 'lucide-react'
import type { CustomSelectOption } from './CustomSelect'
import type { MenuCoords } from './customSelectPosition'

interface CustomSelectMenuProps {
  listboxId: string
  ariaLabel?: string
  menuRef: RefObject<HTMLDivElement | null>
  optionRefs: MutableRefObject<Record<number, HTMLButtonElement | null>>
  menuCoords: MenuCoords | null
  menuClassName: string
  showSearch: boolean
  searchQuery: string
  searchPlaceholder: string
  emptyLabel: string
  value: string
  activeIndex: number
  options: readonly CustomSelectOption[]
  onSearchChange: (nextQuery: string) => void
  onSearchKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void
  onHoverIndex: (idx: number) => void
  onSelectIndex: (idx: number) => void
}

export function CustomSelectMenu({
  listboxId,
  ariaLabel,
  menuRef,
  optionRefs,
  menuCoords,
  menuClassName,
  showSearch,
  searchQuery,
  searchPlaceholder,
  emptyLabel,
  value,
  activeIndex,
  options,
  onSearchChange,
  onSearchKeyDown,
  onHoverIndex,
  onSelectIndex,
}: CustomSelectMenuProps) {
  return (
    <div
      ref={menuRef}
      id={listboxId}
      role="listbox"
      aria-label={ariaLabel}
      data-weft-select-listbox="true"
      data-side={menuCoords?.side ?? 'bottom'}
      onMouseDown={(e) => e.stopPropagation()}
      style={
        menuCoords
          ? {
              position: 'fixed',
              top: menuCoords.top,
              bottom: menuCoords.bottom,
              left: menuCoords.left,
              minWidth: menuCoords.minWidth,
              maxWidth: menuCoords.maxWidth,
            }
          : { position: 'fixed', top: 0, left: 0, minWidth: 168 }
      }
      className={`weft-elevated-surface weft-popover-enter z-[var(--z-nested-popover)] overflow-hidden rounded-[var(--radius-card,14px)] p-1.5 ${menuClassName}`}
    >
      {showSearch && (
        <div className="mb-1.5 flex items-center gap-1.5 rounded-[var(--radius-control-sm,8px)] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1">
          <Search className="h-3 w-3 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={onSearchKeyDown}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="weft-bare-input h-5 min-w-0 flex-1 bg-transparent text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
          />
        </div>
      )}

      <div
        style={menuCoords ? { maxHeight: menuCoords.maxHeight } : undefined}
        className="max-h-64 space-y-0.5 overflow-y-auto"
      >
        {options.length === 0 ? (
          <div className="px-2.5 py-3 text-center text-[11px] text-[var(--ink-3)]">
            {emptyLabel}
          </div>
        ) : (
          options.map((opt, idx) => {
            const isSelected = opt.value === value
            const isActive = idx === activeIndex
            const prevGroup = idx > 0 ? options[idx - 1]?.group : undefined
            const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup)
            return (
              <div key={`${opt.value}-${idx}`}>
                {showGroupHeader && (
                  <div
                    className={`px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)] ${
                      idx > 0 ? 'mt-1.5 border-t border-[var(--line)] pt-2' : 'pt-0.5'
                    }`}
                  >
                    {opt.group}
                  </div>
                )}
                <button
                  ref={(el) => {
                    optionRefs.current[idx] = el
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onMouseEnter={() => {
                    if (!opt.disabled) onHoverIndex(idx)
                  }}
                  onClick={() => onSelectIndex(idx)}
                  className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-control-sm,8px)] px-2.5 py-1.5 text-left text-xs transition-colors duration-[var(--dur-micro)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--bg-active)]/80 font-medium text-[var(--ink)]'
                      : isActive
                        ? 'bg-[var(--bg-hover)] text-[var(--ink)]'
                        : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {opt.dotColor && (
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/10"
                        style={{ backgroundColor: opt.dotColor }}
                      />
                    )}
                    {opt.icon && (
                      <span className="flex shrink-0 items-center text-[var(--ink-3)]">
                        {opt.icon}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate leading-snug">{opt.label}</div>
                      {opt.description && (
                        <div className="mt-0.5 truncate text-[10px] leading-snug text-[var(--ink-3)]">
                          {opt.description}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {opt.badge && (
                      <span className="rounded-[var(--radius-micro,4px)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-3)]">
                        {opt.badge}
                      </span>
                    )}
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 text-[var(--signal)]" strokeWidth={2.25} />
                    )}
                  </div>
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
