import { useEffect, useRef, useState } from 'react'
import { CheckSquare, Frame, Image as ImageIcon, Plus, StickyNote } from 'lucide-react'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'

export interface CanvasAddMenuProps {
  readOnly: boolean
  onAddTask: () => void
  onAddNote: () => void
  onAddFrame: () => void
  onOpenMountAsset: () => void
}

const ITEM_CLASS =
  'flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer'

/** "＋ Add card" dropdown (#33 toolbar): task / sticky / frame / mount asset. */
export function CanvasAddMenu({
  readOnly,
  onAddTask,
  onAddNote,
  onAddFrame,
  onOpenMountAsset,
}: CanvasAddMenuProps) {
  const { st } = useM13SpatialT()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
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

  if (readOnly) return null

  const run = (fn: () => void) => {
    setOpen(false)
    fn()
  }

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="canvas-add-menu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer"
      >
        <Plus className="h-3.5 w-3.5 shrink-0" />
        <span>{st('canvas.addNode')}</span>
      </button>

      {open && (
        <div
          data-testid="canvas-add-menu"
          role="menu"
          className="absolute bottom-full left-0 z-[80] mb-2 w-48 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-float)]"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="canvas-add-task"
            onClick={() => run(onAddTask)}
            className={ITEM_CLASS}
          >
            <CheckSquare className="h-3.5 w-3.5 text-[var(--signal)]" />
            <span>{st('canvas.kindTask')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="canvas-add-note"
            onClick={() => run(onAddNote)}
            className={ITEM_CLASS}
          >
            <StickyNote className="h-3.5 w-3.5 text-[var(--note-cream-dot)]" />
            <span>{st('canvas.kindNote')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="canvas-add-frame"
            onClick={() => run(onAddFrame)}
            className={ITEM_CLASS}
          >
            <Frame className="h-3.5 w-3.5 text-[var(--ok)]" />
            <span>{st('canvas.kindFrame')}</span>
          </button>
          <div className="my-1 h-px bg-[var(--line)]" />
          <button
            type="button"
            role="menuitem"
            data-testid="canvas-add-asset"
            onClick={() => run(onOpenMountAsset)}
            className={ITEM_CLASS}
          >
            <ImageIcon className="h-3.5 w-3.5 text-[var(--ink-2)]" />
            <span>{st('canvas.mountAssetHere')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
