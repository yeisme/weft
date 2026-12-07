import { useEffect, useRef, useState, type ReactNode } from 'react'
import { GripVertical, X } from 'lucide-react'

export interface FloatingRailTab {
  id: string
  label: string
  badge?: number | string
}

interface FloatingRightRailProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  subtitle?: ReactNode
  headerActions?: ReactNode
  tabs?: readonly FloatingRailTab[]
  activeTab?: string
  onSelectTab?: (tabId: string) => void
  initialWidth?: number
  width?: number
  onWidthChange?: (width: number) => void
  minWidth?: number
  maxWidth?: number
  backdrop?: boolean
  embedded?: boolean
  testId?: string
  children: ReactNode
}

export function FloatingRightRail({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  tabs,
  activeTab,
  onSelectTab,
  initialWidth = 440,
  width: controlledWidth,
  onWidthChange,
  minWidth = 380,
  maxWidth = 560,
  backdrop = true,
  embedded = false,
  testId = 'floating-right-rail',
  children,
}: FloatingRightRailProps) {
  const [internalWidth, setInternalWidth] = useState(initialWidth)
  const [resizing, setResizing] = useState(false)
  const startXRef = useRef(0)
  const startWidthRef = useRef(initialWidth)

  const currentWidth = controlledWidth ?? internalWidth

  useEffect(() => {
    if (!open || embedded) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [embedded, onClose, open])

  useEffect(() => {
    if (!resizing) return
    const onMouseMove = (e: MouseEvent) => {
      const delta = startXRef.current - e.clientX
      const next = Math.min(maxWidth, Math.max(minWidth, Math.round(startWidthRef.current + delta)))
      if (onWidthChange) onWidthChange(next)
      else setInternalWidth(next)
    }
    const onMouseUp = () => setResizing(false)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [maxWidth, minWidth, onWidthChange, resizing])

  if (!open) return null

  const railNode = (
    <aside
      data-testid={testId}
      role={embedded ? 'complementary' : 'dialog'}
      aria-modal={embedded ? undefined : backdrop ? 'true' : undefined}
      style={{ width: `${currentWidth}px`, maxWidth: 'calc(100vw - 24px)' }}
      className={`weft-glass weft-float flex flex-col overflow-hidden rounded-3xl ${
        embedded
          ? 'relative h-full shrink-0'
          : 'fixed bottom-3 right-3 top-3 z-50'
      }`}
    >
      {/* Left edge resize drag handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        data-testid={`${testId}-resize-handle`}
        onMouseDown={(e) => {
          e.preventDefault()
          startXRef.current = e.clientX
          startWidthRef.current = currentWidth
          setResizing(true)
        }}
        className="group absolute bottom-6 left-0 top-6 z-20 flex w-2.5 -translate-x-0.5 cursor-col-resize items-center justify-center"
      >
        <span
          className={`flex h-10 w-1.5 items-center justify-center rounded-full transition-colors ${
            resizing
              ? 'bg-[var(--accent)]'
              : 'bg-transparent group-hover:bg-[var(--border-strong)]'
          }`}
        >
          <GripVertical className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-60" />
        </span>
      </div>

      {/* Header */}
      <header className="flex items-start justify-between gap-2.5 border-b border-[var(--border-hairline)] px-5 pb-3.5 pt-4">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
            {title}
          </div>
          {subtitle && (
            <div className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
              {subtitle}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {headerActions}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            data-testid={`${testId}-close`}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Segmented Tabs */}
      {tabs && tabs.length > 0 && onSelectTab && (
        <div className="border-b border-[var(--border-hairline)] px-4 py-2">
          <div
            role="tablist"
            className="grid gap-1 rounded-2xl bg-[var(--bg-well)] p-1"
            style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
          >
            {tabs.map((tab) => {
              const selected = tab.id === activeTab
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`${testId}-tab-${tab.id}`}
                  onClick={() => onSelectTab(tab.id)}
                  className={`flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition-all cursor-pointer ${
                    selected
                      ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  {tab.badge !== undefined && tab.badge !== 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 font-mono text-[9px] tabular-nums ${
                        selected
                          ? 'bg-[var(--accent-fg)]/15 text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-panel)] text-[var(--text-muted)]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
    </aside>
  )

  if (embedded) return railNode

  if (backdrop) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[3px]">
        <div className="h-full w-full" onClick={onClose} aria-hidden="true" />
        {railNode}
      </div>
    )
  }

  return railNode
}
