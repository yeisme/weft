import { useEffect, useRef, useState } from 'react'
import {
  CheckSquare,
  Frame,
  Grid2x2,
  Image as ImageIcon,
  Maximize,
  Minus,
  Plus,
  Redo2,
  StickyNote,
  Undo2,
} from 'lucide-react'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'

export interface CanvasToolbarProps {
  zoom: number
  snapToGrid: boolean
  canUndo: boolean
  canRedo: boolean
  readOnly: boolean
  selectedCount: number
  onAddTask: () => void
  onAddNote: () => void
  onAddFrame: () => void
  onOpenMountAsset: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onFitView: () => void
  onToggleSnap: () => void
  onUndo: () => void
  onRedo: () => void
}

export function CanvasToolbar({
  zoom,
  snapToGrid,
  canUndo,
  canRedo,
  readOnly,
  selectedCount,
  onAddTask,
  onAddNote,
  onAddFrame,
  onOpenMountAsset,
  onZoomIn,
  onZoomOut,
  onFitView,
  onToggleSnap,
  onUndo,
  onRedo,
}: CanvasToolbarProps) {
  const { st } = useM13SpatialT()
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const addRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!addMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (addRef.current && !addRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddMenuOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [addMenuOpen])

  const iconBtn =
    'flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer'

  return (
    <div
      data-testid="canvas-toolbar"
      role="toolbar"
      aria-label={st('canvas.toolbarAria')}
      className="absolute bottom-16 left-1/2 z-[75] flex -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-1 shadow-[var(--shadow-float)]"
    >
      {/* Add card dropdown */}
      {!readOnly && (
        <div ref={addRef} className="relative">
          <button
            type="button"
            data-testid="canvas-add-menu-btn"
            aria-expanded={addMenuOpen}
            onClick={() => setAddMenuOpen((v) => !v)}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{st('canvas.addNode')}</span>
          </button>

          {addMenuOpen && (
            <div
              data-testid="canvas-add-menu"
              className="absolute bottom-full left-0 z-[80] mb-2 w-48 rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-float)]"
            >
              <button
                type="button"
                data-testid="canvas-add-task"
                onClick={() => {
                  setAddMenuOpen(false)
                  onAddTask()
                }}
                className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <CheckSquare className="h-3.5 w-3.5 text-[var(--signal)]" />
                <span>{st('canvas.kindTask')}</span>
              </button>
              <button
                type="button"
                data-testid="canvas-add-note"
                onClick={() => {
                  setAddMenuOpen(false)
                  onAddNote()
                }}
                className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <StickyNote className="h-3.5 w-3.5 text-[var(--star)]" />
                <span>{st('canvas.kindNote')}</span>
              </button>
              <button
                type="button"
                data-testid="canvas-add-frame"
                onClick={() => {
                  setAddMenuOpen(false)
                  onAddFrame()
                }}
                className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Frame className="h-3.5 w-3.5 text-[var(--ok)]" />
                <span>{st('canvas.kindFrame')}</span>
              </button>
              <div className="my-1 h-px bg-[var(--line)]" />
              <button
                type="button"
                data-testid="canvas-add-asset"
                onClick={() => {
                  setAddMenuOpen(false)
                  onOpenMountAsset()
                }}
                className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ImageIcon className="h-3.5 w-3.5 text-[var(--ink-2)]" />
                <span>{st('canvas.mountAssetHere')}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <span className="mx-0.5 h-4 w-px bg-[var(--line)]" />

      {/* Zoom controls */}
      <button
        type="button"
        data-testid="canvas-zoom-out"
        title={st('canvas.zoomOut')}
        aria-label={st('canvas.zoomOut')}
        onClick={onZoomOut}
        className={iconBtn}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span
        data-testid="canvas-zoom-pct"
        className="min-w-[40px] text-center font-mono text-[11px] font-medium tabular-nums text-[var(--ink)]"
      >
        {Math.round(zoom * 100)}%
      </span>
      <button
        type="button"
        data-testid="canvas-zoom-in"
        title={st('canvas.zoomIn')}
        aria-label={st('canvas.zoomIn')}
        onClick={onZoomIn}
        className={iconBtn}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        data-testid="canvas-fit-btn"
        title={st('canvas.fitView')}
        aria-label={st('canvas.fitView')}
        onClick={onFitView}
        className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <Maximize className="h-3 w-3" />
        <span className="hidden md:inline">{st('canvas.fitView')}</span>
      </button>

      <span className="mx-0.5 h-4 w-px bg-[var(--line)]" />

      {/* Snap 16px */}
      <button
        type="button"
        data-testid="canvas-snap-toggle"
        aria-pressed={snapToGrid}
        title={st('canvas.snapGrid')}
        onClick={onToggleSnap}
        className={`inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors cursor-pointer ${
          snapToGrid
            ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
            : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
        }`}
      >
        <Grid2x2 className="h-3 w-3" />
        <span className="hidden lg:inline">{st('canvas.snapGrid')}</span>
      </button>

      {!readOnly && (
        <>
          <span className="mx-0.5 h-4 w-px bg-[var(--line)]" />
          <button
            type="button"
            data-testid="canvas-undo-btn"
            title={st('canvas.undo')}
            aria-label={st('canvas.undo')}
            disabled={!canUndo}
            onClick={onUndo}
            className={iconBtn}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="canvas-redo-btn"
            title={st('canvas.redo')}
            aria-label={st('canvas.redo')}
            disabled={!canRedo}
            onClick={onRedo}
            className={iconBtn}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </>
      )}

      {selectedCount > 1 && (
        <span className="ml-1 rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)]">
          {st('canvas.selectedCount', { count: selectedCount })}
        </span>
      )}
    </div>
  )
}
