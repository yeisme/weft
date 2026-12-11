import { GitBranch, Grid2x2, LayoutGrid, Loader2, Redo2, Search, Undo2 } from 'lucide-react'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useUIStore } from '../../state/ui'
import type { CanvasArrangeMode } from './canvasArrange'
import type { CanvasEdgeRouting } from './canvasHelpers'
import { CanvasAddMenu } from './CanvasAddMenu'
import { CanvasArrangeMenu } from './CanvasArrangeMenu'
import { CanvasExportMenu } from './CanvasExportMenu'

export interface CanvasToolbarProps {
  boardId: string
  boardTitle?: string
  nodeCount: number
  nodes?: readonly CanvasNodeDTO[]
  edges?: readonly CanvasEdgeDTO[]
  edgeRouting?: CanvasEdgeRouting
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
  onToggleSnap: () => void
  onToggleSearch: () => void
  onAutoLayout: () => void
  onArrangeMode?: (mode: CanvasArrangeMode) => void
  onCycleEdgeRouting?: () => void
  onExportedProject: (projectId: string) => void
  onUndo: () => void
  onRedo: () => void
}

const SEP = <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--line)]" />

/**
 * Bottom-centre pill (#33): add / snap / tidy / search / undo / export. Zoom, fit and the
 * minimap moved to the bottom-right glass \`CanvasZoomIsland\`.
 */
export function CanvasToolbar({
  boardId,
  boardTitle,
  nodeCount,
  nodes = [],
  edges = [],
  edgeRouting = 'bezier',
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
  onToggleSnap,
  onToggleSearch,
  onAutoLayout,
  onArrangeMode,
  onCycleEdgeRouting,
  onExportedProject,
  onUndo,
  onRedo,
}: CanvasToolbarProps) {
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const stagedDispatchOpen = useUIStore((s) => Boolean(s.stagedDispatch))

  const iconBtn =
    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer'

  if (stagedDispatchOpen) return null

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-3 z-[25] flex justify-center px-3"
    >
      <div
        data-testid="canvas-toolbar"
        role="toolbar"
        aria-label={st('canvas.toolbarAria')}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="pointer-events-auto flex w-max max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-1 shadow-[var(--shadow-float)] [scrollbar-width:none]"
      >
        <CanvasAddMenu
          readOnly={readOnly}
          onAddTask={onAddTask}
          onAddNote={onAddNote}
          onAddFrame={onAddFrame}
          onOpenMountAsset={onOpenMountAsset}
        />

        {SEP}

        {/* Snap 16px */}
        <button
          type="button"
          data-testid="canvas-snap-toggle"
          aria-pressed={snapToGrid}
          title={st('canvas.snapGrid')}
          aria-label={st('canvas.snapGrid')}
          onClick={onToggleSnap}
          className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
            compact ? 'w-8 px-0' : 'px-2'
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
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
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

        {!readOnly && onArrangeMode && (
          <CanvasArrangeMenu disabled={nodeCount === 0 || isAutoLayouting} onArrange={onArrangeMode} />
        )}

        {onCycleEdgeRouting && (
          <button
            type="button"
            data-testid="canvas-edge-style-toggle"
            title={m20t('canvas.edgeStyleLabel')}
            aria-label={m20t('canvas.edgeStyleLabel')}
            onClick={onCycleEdgeRouting}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <GitBranch className="h-3 w-3 shrink-0" />
            {!compact && (
              <span className="hidden lg:inline">
                {edgeRouting === 'bezier'
                  ? m20t('canvas.edgeStyleBezier')
                  : edgeRouting === 'orthogonal'
                    ? m20t('canvas.edgeStyleOrthogonal')
                    : m20t('canvas.edgeStyleDashed')}
              </span>
            )}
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
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
            searchOpen
              ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
              : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <Search className="h-3.5 w-3.5" />
        </button>

        {!readOnly && (
          <>
            {SEP}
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

        {SEP}
        <CanvasExportMenu
          boardId={boardId}
          boardTitle={boardTitle}
          nodeCount={nodeCount}
          nodes={nodes}
          edges={edges}
          edgeRouting={edgeRouting}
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
