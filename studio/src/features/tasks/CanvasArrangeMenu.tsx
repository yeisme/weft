import { useEffect, useRef, useState } from 'react'
import { Columns3, Grid2x2, Rows3, SlidersHorizontal } from 'lucide-react'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import type { CanvasArrangeMode } from './canvasArrange'

export interface CanvasArrangeMenuProps {
  disabled: boolean
  onArrange: (mode: CanvasArrangeMode) => void
}

export function CanvasArrangeMenu({ disabled, onArrange }: CanvasArrangeMenuProps) {
  const { m20t } = useM20CanvasT()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const options: Array<{ mode: CanvasArrangeMode; label: string; icon: typeof Grid2x2; testId: string }> = [
    {
      mode: 'snap-grid',
      label: m20t('canvas.arrangeSnapGrid'),
      icon: Grid2x2,
      testId: 'canvas-arrange-snap-grid',
    },
    {
      mode: 'row-flow',
      label: m20t('canvas.arrangeRowFlow'),
      icon: Rows3,
      testId: 'canvas-arrange-row-flow',
    },
    {
      mode: 'columns',
      label: m20t('canvas.arrangeColumns'),
      icon: Columns3,
      testId: 'canvas-arrange-columns',
    },
  ]

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="canvas-arrange-menu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={m20t('canvas.arrangeMenuAria')}
        title={m20t('canvas.arrangeMenuAria')}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-35 ${
          open
            ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
            : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
        }`}
      >
        <SlidersHorizontal className="h-3 w-3 shrink-0" />
        <span className="hidden @min-[800px]:inline">{m20t('canvas.arrangeMenu')}</span>
      </button>

      {open && (
        <div
          data-testid="canvas-arrange-menu"
          role="menu"
          className="absolute left-0 top-full z-[82] mt-2 w-48 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)]"
        >
          {options.map((opt) => {
            const Icon = opt.icon
            return (
              <button
                key={opt.mode}
                type="button"
                role="menuitem"
                data-testid={opt.testId}
                onClick={() => {
                  onArrange(opt.mode)
                  setOpen(false)
                }}
                className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--ink-2)]" />
                <span>{opt.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
