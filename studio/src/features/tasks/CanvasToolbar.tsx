import {
  GitBranch,
  Grid2x2,
  Hand,
  LayoutGrid,
  Loader2,
  MousePointer2,
  Redo2,
  Search,
  Undo2,
} from 'lucide-react'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useUIStore } from '../../state/ui'
import type { CanvasArrangeMode } from './canvasArrange'
import type { CanvasEdgeRouting } from './canvasHelpers'
import type { CanvasInteractionMode } from './useSpatialCanvasInteractions'
import { CanvasAddMenu } from './CanvasAddMenu'
import { CanvasArrangeMenu } from './CanvasArrangeMenu'
import { CanvasExportMenu } from './CanvasExportMenu'
import { CanvasNextStepButton } from './CanvasNextStepButton'

export interface CanvasNextStepConfig {
  busy: boolean
  disabled: boolean
  onExport: () => void
}

export interface CanvasToolbarProps {
  boardId: string
  boardTitle?: string
  nodeCount: number
  nodes?: readonly CanvasNodeDTO[]
  edges?: readonly CanvasEdgeDTO[]
  edgeRouting?: CanvasEdgeRouting
  snapToGrid: boolean
  interactionMode?: CanvasInteractionMode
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
  onToggleInteractionMode?: () => void
  onToggleSnap: () => void
  onToggleSearch: () => void
  onAutoLayout: () => void
  onArrangeMode?: (mode: CanvasArrangeMode) => void
  onCycleEdgeRouting?: () => void
  onExportedProject: (projectId: string) => void
  onUndo: () => void
  onRedo: () => void
  /** Canvas → Build hand-off (#8): the single filled --accent next-step control. */
  nextStep?: CanvasNextStepConfig
}

const SEP = <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--line)]" />

/**
 * Top-centre pill (#33): add / snap / tidy / arrange / search / undo / export, ending in the single
 * Canvas → Build next-step CTA (#8). Zoom, fit and the minimap live in the bottom-right glass
 * `CanvasZoomIsland`. Every control is >= 44px on phones and settles to 32px from md up (#9).
 */
export function CanvasToolbar({
  boardId,
  boardTitle,
  nodeCount,
  nodes = [],
  edges = [],
  edgeRouting = 'bezier',
  snapToGrid,
  interactionMode = 'pan',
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
  onToggleInteractionMode,
  onToggleSnap,
  onToggleSearch,
  onAutoLayout,
  onArrangeMode,
  onCycleEdgeRouting,
  onExportedProject,
  onUndo,
  onRedo,
  nextStep,
}: CanvasToolbarProps) {
  const { locale } = useI18n()
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const isZh = locale === 'zh-CN'
  const stagedDispatchOpen = useUIStore((s) => Boolean(s.stagedDispatch))

  // Every icon-only control is >= 44px on phones and settles to 32px from md up (#9).
  const iconBtn =
    'flex h-11 w-11 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer'
  const pillBtn =
    'inline-flex h-11 md:h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium transition-colors duration-[var(--dur-micro)] cursor-pointer'

  if (stagedDispatchOpen) return null

  return (
    <>
      <div className="@container pointer-events-none absolute inset-x-0 top-2.5 z-[25] flex justify-center px-3">
        <div
          data-testid="canvas-toolbar"
          role="toolbar"
          aria-label={st('canvas.toolbarAria')}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="pointer-events-auto flex w-max max-w-full items-center gap-1 whitespace-nowrap rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-0.5 shadow-[var(--shadow-float)]"
        >
          {/* Tools scroll horizontally on narrow boards; the next-step CTA below stays pinned. */}
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
            {/* The add trigger is demoted to a quiet pill so the board keeps exactly ONE filled
                `--accent` control on screen: the Canvas → Build next-step CTA (#8). */}
            <div
              data-canvas-quiet-accent="true"
              className="shrink-0 [&>button]:bg-[var(--bg-well)] [&>button]:text-[var(--ink)]"
            >
              <CanvasAddMenu
                readOnly={readOnly}
                onAddTask={onAddTask}
                onAddNote={onAddNote}
                onAddFrame={onAddFrame}
                onOpenMountAsset={onOpenMountAsset}
              />
            </div>

            {onToggleInteractionMode && (
              <>
                {SEP}
                <button
                  type="button"
                  data-testid="canvas-mode-toggle"
                  aria-pressed={interactionMode === 'select'}
                  title={
                    interactionMode === 'pan'
                      ? isZh
                        ? '当前：抓手平移（点击切为框选，或按住 Shift 框选）'
                        : 'Hand pan mode (click for Select marquee, or Shift+drag)'
                      : isZh
                        ? '当前：框选模式（点击切回抓手平移，Space/双指仍可平移）'
                        : 'Select marquee mode (click for Hand pan; Space/scroll still pans)'
                  }
                  aria-label={
                    interactionMode === 'pan'
                      ? isZh
                        ? '抓手平移'
                        : 'Hand pan'
                      : isZh
                        ? '框选模式'
                        : 'Select marquee'
                  }
                  onClick={onToggleInteractionMode}
                  className={`inline-flex h-11 md:h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full text-[11px] font-medium transition-colors duration-[var(--dur-micro)] cursor-pointer ${
                    compact ? 'w-11 md:w-8 px-0' : 'px-2'
                  } ${
                    interactionMode === 'select'
                      ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                  }`}
                >
                  {interactionMode === 'pan' ? (
                    <Hand className="h-3 w-3 shrink-0" />
                  ) : (
                    <MousePointer2 className="h-3 w-3 shrink-0" />
                  )}
                  {!compact && (
                    <span className="hidden @min-[800px]:inline">
                      {interactionMode === 'pan'
                        ? isZh
                          ? '抓手'
                          : 'Pan'
                        : isZh
                          ? '框选'
                          : 'Select'}
                    </span>
                  )}
                </button>
              </>
            )}

          {SEP}

          {/* Snap to the shared 16px grid */}
          <button
            type="button"
            data-testid="canvas-snap-toggle"
            aria-pressed={snapToGrid}
            title={st('canvas.snapGrid')}
            aria-label={st('canvas.snapGrid')}
            onClick={onToggleSnap}
            className={`inline-flex h-11 md:h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full text-[11px] font-medium transition-colors duration-[var(--dur-micro)] cursor-pointer ${
              compact ? 'w-11 md:w-8 px-0' : 'px-2'
            } ${
              snapToGrid
                ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Grid2x2 className="h-3 w-3 shrink-0" />
            {!compact && <span className="hidden @min-[800px]:inline">{st('canvas.snapGrid')}</span>}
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
              className={`${pillBtn} text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35`}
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
            <CanvasArrangeMenu
              disabled={nodeCount === 0 || isAutoLayouting}
              onArrange={onArrangeMode}
            />
          )}

          {onCycleEdgeRouting && (
            <button
              type="button"
              data-testid="canvas-edge-style-toggle"
              title={m20t('canvas.edgeStyleLabel')}
              aria-label={m20t('canvas.edgeStyleLabel')}
              onClick={onCycleEdgeRouting}
              className={`${pillBtn} text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]`}
            >
              <GitBranch className="h-3 w-3 shrink-0" />
              {!compact && (
                <span className="hidden @min-[800px]:inline">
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
            className={`flex h-11 w-11 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-[var(--dur-micro)] cursor-pointer ${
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
        </div>

        {nextStep && (
          <div className="flex items-center gap-1">
            {SEP}
            <CanvasNextStepButton
              busy={nextStep.busy}
              disabled={readOnly || nodeCount === 0 || nextStep.busy}
              compact={compact}
              onExport={nextStep.onExport}
            />
          </div>
        )}

        {selectedCount > 1 && (
          <span className="ml-1 shrink-0 whitespace-nowrap rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)]">
            {st('canvas.selectedCount', { count: selectedCount })}
          </span>
        )}
      </div>
    </div>

      <div
        data-testid="canvas-interaction-hint"
        className={`pointer-events-none absolute bottom-3 left-3 z-[20] hidden rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/90 px-2.5 py-1 text-[10.5px] text-[var(--ink-3)] shadow-2xs transition-opacity duration-200 sm:block ${
          nodeCount === 0 ? 'opacity-85' : 'opacity-0 group-hover/stage:opacity-90'
        }`}
      >
        {isZh
          ? '双指滚轮平移 · ⌘滚轮缩放 · 双击空白新建'
          : 'Scroll to pan · ⌘+scroll to zoom · Double-click to add'}
      </div>
    </>
  )
}
