import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

interface SplitPaneProps {
  /** Which side has the fixed pixel width being resized. */
  fixedSide: 'left' | 'right'
  defaultSize: number
  minSize: number
  maxSize: number
  storageKey?: string
  collapsed?: boolean
  left: ReactNode
  right: ReactNode
  className?: string
}

function readStoredSize(key: string | undefined, fallback: number, min: number, max: number): number {
  if (!key) return fallback
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (!raw) return fallback
    const num = Number(raw)
    if (!Number.isNaN(num) && num >= min && num <= max) return num
  } catch {
    // Ignore storage read errors.
  }
  return fallback
}

function writeStoredSize(key: string | undefined, size: number): void {
  if (!key) return
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(Math.round(size)))
    }
  } catch {
    // Ignore storage write errors.
  }
}

export function SplitPane({
  fixedSide,
  defaultSize,
  minSize,
  maxSize,
  storageKey,
  collapsed = false,
  left,
  right,
  className = '',
}: SplitPaneProps) {
  const [size, setSize] = useState<number>(() =>
    readStoredSize(storageKey, defaultSize, minSize, maxSize),
  )
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{ startX: number; startSize: number } | null>(null)

  const clamp = useCallback(
    (val: number) => Math.max(minSize, Math.min(maxSize, Math.round(val))),
    [maxSize, minSize],
  )

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const delta = e.clientX - drag.startX
      const next = fixedSide === 'left' ? drag.startSize + delta : drag.startSize - delta
      setSize(clamp(next))
    }
    const onUp = () => {
      setDragging(false)
      dragRef.current = null
      setSize((cur) => {
        writeStoredSize(storageKey, cur)
        return cur
      })
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [clamp, dragging, fixedSide, storageKey])

  const handleReset = () => {
    setSize(defaultSize)
    writeStoredSize(storageKey, defaultSize)
  }

  const showFixed = !collapsed
  const divider = (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={size}
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      title="Drag to resize · Double-click to reset"
      onMouseDown={(e) => {
        e.preventDefault()
        dragRef.current = { startX: e.clientX, startSize: size }
        setDragging(true)
      }}
      onDoubleClick={handleReset}
      className={`group relative z-10 w-1 shrink-0 cursor-col-resize transition-colors ${
        dragging
          ? 'bg-[var(--info)]'
          : 'bg-[var(--border-hairline)] hover:bg-[var(--border-strong)]'
      }`}
    >
      <span className="absolute inset-y-0 -left-1 -right-1" />
    </div>
  )

  return (
    <div className={`flex min-h-0 min-w-0 flex-1 overflow-hidden ${className}`}>
      {fixedSide === 'left' ? (
        <>
          {showFixed && (
            <div
              style={{ width: `${size}px` }}
              className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden"
            >
              {left}
            </div>
          )}
          {showFixed && divider}
          <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {right}
          </div>
        </>
      ) : (
        <>
          <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {left}
          </div>
          {showFixed && divider}
          {showFixed && (
            <div
              style={{ width: `${size}px` }}
              className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden"
            >
              {right}
            </div>
          )}
        </>
      )}
    </div>
  )
}
