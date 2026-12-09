import { useEffect, useRef, useState } from 'react'
import {
  CheckSquare,
  Frame,
  Grid2x2,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Maximize,
  Minus,
  Plus,
  Redo2,
  Search,
  StickyNote,
  Undo2,
} from 'lucide-react'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useUIStore } from '../../state/ui'
import { CanvasExportMenu } from './CanvasExportMenu'

export interface CanvasToolbarProps {
  boardId: string
  boardTitle?: string
  nodeCount: number
  zoom: number
  snapToGrid: boolean
  searchOpen: boolean
  isAutoLayouting: boolean
  canUndo: boolean
  canRedo: boolean
  readOnly: boolean
  compact?: boolean
  selectedCount: number
  onAddTask: () => void
  onAddNote: () => void
  onAddFrame: () => void
  onOpenMountAsset: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onFitView: () => void
  onToggleSnap: () => void
  onToggleSearch: () => void
  onAutoLayout: () => void
  onExportedProject: (projectId: string) => void
  onUndo: () => void
  onRedo: () => void
}

export function CanvasToolbar({
  boardId,
  boardTitle,
  nodeCount,
  zoom,
  snapToGrid,
  searchOpen,
  isAutoLayouting,
  canUndo,
  canRedo,
  readOnly,
  compact = false,
  selectedCount,
  onAddTask,
  onAddNote,
  onAddFrame,
  onOpenMountAsset,
  onZoomIn,
  onZoomOut,
  onFitView,
  onToggleSnap,
  onToggleSearch,
  onAutoLayout,
  onExportedProject,
  onUndo,
  onRedo,
}: CanvasToolbarProps) {
  const { st } = useM13SpatialT()
  const stagedDispatchOpen = useUIStore((s) => Boolean(s.stagedDispatch))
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
    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer'

  if (stagedDispatchOpen) return null

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 bottom-16 z-[25] flex justify-center px-3 ${
        compact ? 'sm:pl-[194px] sm:pr-4' : ''
      }`}
    >
      <div
        data-testid="canvas-toolbar"
        role="toolbar"
        aria-label={st('canvas.toolbarAria')}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="pointer-events-auto flex w-max max-w-full items-center gap-1 whitespace-nowrap rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-1 shadow-[var(--shadow-float)]"
      >
        {/* Add card dropdown */}
        {!readOnly && (
          <div ref={addRef} className="relative shrink-0">
            <button
              type="button"
              data-testid="canvas-add-menu-btn"
              aria-expanded={addMenuOpen}
              onClick={() => setAddMenuOpen((v) => !v)}
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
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

      <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--line)]" />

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
        className="min-w-[38px] shrink-0 text-center font-mono text-[11px] font-medium tabular-nums text-[var(--ink)]"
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
        className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer ${
          compact ? 'w-7 px-0' : 'px-2'
        }`}
      >
        <Maximize className="h-3 w-3 shrink-0" />
        {!compact && <span className="hidden md:inline">{st('canvas.fitView')}</span>}
      </button>

      <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--line)]" />

      {/* Snap 16px */}
      <button
        type="button"
        data-testid="canvas-snap-toggle"
        aria-pressed={snapToGrid}
        title={st('canvas.snapGrid')}
        aria-label={st('canvas.snapGrid')}
        onClick={onToggleSnap}
        className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
          compact ? 'w-7 px-0' : 'px-2'
        } ${
          snapToGrid
            ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
            : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
        }`}
      >
        <Grid2x2 className="h-3 w-3 shrink-0" />
        {!compact && <span className="hidden lg:inline">{st('canvas.snapGrid')}</span>}
      </button>

      {/* Tidy Auto-Layout */}
      {!readOnly && (
        <button
          type="button"
          data-testid="canvas-auto-layout-btn"
          title={st('canvas.autoLayout')}
          aria-label={st('canvas.autoLayout')}
          disabled={nodeCount === 0 || isAutoLayouting}
          onClick={onAutoLayout}
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
        >
          {isAutoLayouting ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
          ) : (
            <LayoutGrid className="h-3 w-3 shrink-0" />
          )}
          <span className="hidden md:inline">
            {isAutoLayouting ? st('canvas.autoLayoutBusy') : st('canvas.autoLayout')}
          </span>
        </button>
      )}

      {/* Quick node search lens */}
      <button
        type="button"
        data-testid="canvas-search-btn"
        aria-pressed={searchOpen}
        title={st('canvas.searchNodes')}
        aria-label={st('canvas.searchNodes')}
        onClick={onToggleSearch}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
          searchOpen
            ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
            : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
        }`}
      >
        <Search className="h-3.5 w-3.5" />
      </button>

      {!readOnly && (
        <>
          <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--line)]" />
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

      <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--line)]" />
      <CanvasExportMenu
        boardId={boardId}
        boardTitle={boardTitle}
        nodeCount={nodeCount}
        readOnly={readOnly}
        onExportedProject={onExportedProject}
      />

      {selectedCount > 1 && (
        <span className="ml-1 shrink-0 whitespace-nowrap rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)]">
          {st('canvas.selectedCount', { count: selectedCount })}
        </span>
      )}
      </div>
    </div>
  )
}
