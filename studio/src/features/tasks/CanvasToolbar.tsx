import { ArrowUpRight, CheckSquare, Columns3, Ellipsis, Frame, Grid2x2, Hand, Image as ImageIcon, LayoutGrid, Loader2, MousePointer2, Plus, Redo2, Rows3, Search, StickyNote, Undo2 } from 'lucide-react'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import { ToolMenu } from '../../components/page/PageTools'
import { Slot } from '../../components/page/Slots'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import type { CanvasArrangeMode } from './canvasArrange'
import { CanvasExportMenu } from './CanvasExportMenu'
import type { CanvasEdgeRouting } from './canvasHelpers'
import type { CanvasInteractionMode } from './useSpatialCanvasInteractions'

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
  /** Makes a document out of the board. */
  nextStep?: CanvasNextStepConfig
}

const icon = 'h-4 w-4'

/** The tools of the board. They stand in the page's own line, so that nothing lies on the board itself. */
export function CanvasToolbar({
  boardId, boardTitle, nodeCount, nodes = [], edges = [], edgeRouting = 'bezier', snapToGrid, interactionMode = 'pan', searchOpen, isAutoLayouting, canUndo, canRedo, readOnly,
  onAddTask, onAddNote, onAddFrame, onOpenMountAsset, onToggleInteractionMode, onToggleSnap, onToggleSearch, onAutoLayout, onArrangeMode, onCycleEdgeRouting, onExportedProject, onUndo, onRedo, nextStep,
}: CanvasToolbarProps) {
  const zh = useI18n().locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const selecting = interactionMode === 'select'
  const mode = selecting ? (zh ? '正在框选，点一下改回拖动画布' : 'Selecting. Press to drag the board again') : zh ? '拖动画布，点一下改成框选（或按住 Shift 拖）' : 'Dragging the board. Press to select (or hold Shift)'
  const add: ContextMenuItem[] = [
    { id: 'task', label: st('canvas.kindTask'), icon: <CheckSquare className={icon} />, onSelect: onAddTask },
    { id: 'note', label: st('canvas.kindNote'), icon: <StickyNote className={icon} />, onSelect: onAddNote },
    { id: 'frame', label: st('canvas.kindFrame'), icon: <Frame className={icon} />, onSelect: onAddFrame },
    { id: 'line', divider: true },
    { id: 'asset', label: st('canvas.mountAssetHere'), icon: <ImageIcon className={icon} />, onSelect: onOpenMountAsset },
  ]
  const tidy: ContextMenuItem[] = [
    { id: 'auto', label: st('canvas.autoLayout'), icon: <LayoutGrid className={icon} />, onSelect: onAutoLayout },
    ...(onArrangeMode ? [
      { id: 'line', divider: true },
      { id: 'snap-grid', label: m20t('canvas.arrangeSnapGrid'), icon: <Grid2x2 className={icon} />, onSelect: () => onArrangeMode('snap-grid') },
      { id: 'row-flow', label: m20t('canvas.arrangeRowFlow'), icon: <Rows3 className={icon} />, onSelect: () => onArrangeMode('row-flow') },
      { id: 'columns', label: m20t('canvas.arrangeColumns'), icon: <Columns3 className={icon} />, onSelect: () => onArrangeMode('columns') },
    ] : []),
  ]
  const routing = edgeRouting === 'bezier' ? m20t('canvas.edgeStyleBezier') : edgeRouting === 'orthogonal' ? m20t('canvas.edgeStyleOrthogonal') : m20t('canvas.edgeStyleDashed')
  const more: ContextMenuItem[] = [
    { id: 'snap', label: zh ? '拖动时对齐网格' : 'Snap to the grid', checked: snapToGrid, onSelect: onToggleSnap },
    ...(onCycleEdgeRouting ? [{ id: 'edge-style', label: zh ? `连线：${routing}（点一下换）` : `Lines: ${routing} (press to change)`, onSelect: onCycleEdgeRouting }] : []),
  ]
  const button = (testId: string, label: string, Icon: typeof Search, onClick: () => void, rest: { pressed?: boolean; disabled?: boolean; keys?: string[] } = {}) => (
    <Tooltip label={label} keys={rest.keys} side="bottom">
      <button type="button" className="weft-icon-btn" data-testid={testId} aria-label={label} aria-pressed={rest.pressed} disabled={rest.disabled} onClick={onClick}><Icon className={icon} strokeWidth={1.8} /></button>
    </Tooltip>
  )

  return (
    <Slot name="tools">
      <div role="toolbar" aria-label={st('canvas.toolbarAria')} data-testid="canvas-toolbar" className="weft-canvas-tools" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        {!readOnly && <ToolMenu name="canvas-add" label={st('canvas.addNode')} text={zh ? '卡片' : 'Card'} icon={<Plus className={icon} />} items={add} testId="canvas-add-menu-btn" menuTestId="canvas-add-menu" chevron />}
        {!readOnly && <i className="weft-page-rule" aria-hidden="true" />}
        {onToggleInteractionMode && button('canvas-mode-toggle', mode, selecting ? MousePointer2 : Hand, onToggleInteractionMode, { pressed: selecting })}
        {!readOnly && (isAutoLayouting ? <span className="weft-icon-btn" role="status" aria-label={st('canvas.autoLayoutBusy')}><Loader2 className={`${icon} animate-spin`} /></span>
          : nodeCount > 0 && <ToolMenu name="canvas-tidy" label={zh ? '整理' : 'Tidy up'} icon={<LayoutGrid className={icon} strokeWidth={1.8} />} items={tidy} testId="canvas-tidy-btn" menuTestId="canvas-tidy-menu" />)}
        {button('canvas-search-btn', st('canvas.searchNodes'), Search, onToggleSearch, { pressed: searchOpen })}
        {!readOnly && button('canvas-undo-btn', st('canvas.undo'), Undo2, onUndo, { disabled: !canUndo })}
        {!readOnly && button('canvas-redo-btn', st('canvas.redo'), Redo2, onRedo, { disabled: !canRedo })}
        <CanvasExportMenu boardId={boardId} boardTitle={boardTitle} nodeCount={nodeCount} nodes={nodes} edges={edges} edgeRouting={edgeRouting} readOnly={readOnly} onExportedProject={onExportedProject} />
        <ToolMenu name="canvas-more" label={zh ? '更多' : 'More'} icon={<Ellipsis className={icon} />} items={more} testId="canvas-more-btn" menuTestId="canvas-more-menu" />
        {nextStep && !readOnly && (
          <>
            <i className="weft-page-rule" aria-hidden="true" />
            <Tooltip label={zh ? '把画布上的卡片写成一份文档' : 'Turn the cards into a document'} side="bottom">
              <button type="button" className="weft-tool" data-testid="canvas-next-step-btn" aria-busy={nextStep.busy} disabled={nodeCount === 0 || nextStep.busy || nextStep.disabled} onClick={nextStep.onExport}>
                {nextStep.busy ? <Loader2 className={`${icon} animate-spin`} /> : <ArrowUpRight className={icon} />}<span>{nextStep.busy ? (zh ? '正在写…' : 'Writing…') : zh ? '写成文档' : 'Make a document'}</span>
              </button>
            </Tooltip>
          </>
        )}
      </div>
    </Slot>
  )
}
