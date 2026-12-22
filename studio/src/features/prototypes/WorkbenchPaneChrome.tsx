import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import type { PanePresentation } from './workbenchLayout'

/**
 * Presentation chrome for the workbench panes. Each pane keeps one stable slot: crossing a layout
 * threshold only swaps an inline pane for an overlay sheet (same element, new classes), so the
 * inspector keeps its draft prompt and selected tab across the change.
 */
export function WorkbenchPaneSlot({
  side,
  presentation,
  sheetTestId,
  children,
}: {
  side: 'left' | 'right'
  presentation: PanePresentation
  sheetTestId: string
  children: ReactNode
}) {
  const sheet = presentation === 'sheet'
  return (
    <div
      data-testid={sheet ? sheetTestId : undefined}
      className={
        sheet
          ? `absolute inset-y-0 ${side === 'left' ? 'left-0' : 'right-0'} z-20 flex shadow-[var(--shadow-float)]`
          : 'flex shrink-0'
      }
    >
      {children}
    </div>
  )
}

export function WorkbenchResizer({
  testId,
  active,
  onPointerDown,
}: {
  testId: string
  active: boolean
  onPointerDown: (ev: ReactPointerEvent<HTMLDivElement>) => void
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      data-testid={testId}
      onPointerDown={onPointerDown}
      className={`w-1.5 shrink-0 cursor-col-resize transition-colors ${
        active ? 'bg-[var(--signal)]' : 'bg-transparent hover:bg-[var(--line-strong)]'
      }`}
    />
  )
}

/** Click target behind a sheet: dims the preview and dismisses the sheet. */
export function WorkbenchSheetScrim({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      data-testid="proto-sheet-scrim"
      aria-label={label}
      onClick={onClose}
      className="absolute inset-0 z-10 cursor-default bg-[var(--ink)]/10"
    />
  )
}
