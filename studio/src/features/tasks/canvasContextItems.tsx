import { Bot, Check, ChevronsDownUp, ChevronsUpDown, CirclePlay, Copy, Frame, Image as ImageIcon, Maximize, PanelRight, PencilLine, RotateCcw, Shapes, Sparkles, Spline, SquareCheck, StickyNote, Trash2 } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { AssetDTO } from '../../api/types.gen'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { getSwatchLabel } from '../../design/swatches'
import { useI18nStore } from '../../i18n'
import type { M13SpatialCopyKey } from '../../i18n/m13SpatialCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { trackFromAsset } from '../music/audioPeaks'
import { resolveAssetMediaKind } from '../vault/media/mediaKind'
import { translateCanvasCopy, type CanvasCopyKey } from './canvasCopy'
import { CANVAS_SWATCHES, resolveNodeVariant, resolveNoteSwatch, type CanvasNodeVariant } from './canvasHelpers'

export interface CanvasContextBuilderParams {
  worldX: number
  worldY: number
  node?: CanvasNodeDTO
  linkedTask?: TaskDTO
  linkedAsset?: AssetDTO
  readOnly: boolean
  st: (key: M13SpatialCopyKey, params?: Record<string, string | number>) => string
  onRunAgent: (task: TaskDTO) => void
  onToggleTask: (task: TaskDTO) => void
  onSendToAgent: (node: CanvasNodeDTO) => void
  onOpenDetail: (node: CanvasNodeDTO) => void
  /** Begins to write: on a note its text, on a group its name. */
  onWrite: (node: CanvasNodeDTO) => void
  onConnect: (node: CanvasNodeDTO) => void
  onDuplicate: (node: CanvasNodeDTO) => void
  onToggleCollapse: (node: CanvasNodeDTO) => void
  onColor: (node: CanvasNodeDTO, color: string) => void
  onVariant: (node: CanvasNodeDTO, variant: CanvasNodeVariant) => void
  onDeleteNode: (node: CanvasNodeDTO) => void
  onNewTask: (x: number, y: number) => void
  onNewNote: (x: number, y: number) => void
  onNewFrame: (x: number, y: number) => void
  onOpenMountAsset: (x: number, y: number) => void
  onFitView: () => void
}

const icon = 'h-4 w-4'

/** Everything that can be done with a card, which is also how the keys reach it. */
function cardItems(p: CanvasContextBuilderParams, node: CanvasNodeDTO): ContextMenuItem[] {
  const { locale } = useI18nStore.getState()
  const ct = (key: CanvasCopyKey) => translateCanvasCopy(locale, key)
  const { linkedTask: task, linkedAsset: asset, readOnly } = p
  const note = node.kind === 'note'
  const group = node.kind === 'frame'
  const done = task?.status === 'done'
  const sound = asset && resolveAssetMediaKind(asset) === 'audio'
  const variant = resolveNodeVariant(node)
  const marks: readonly [CanvasNodeVariant, CanvasCopyKey][] = [['sticky', 'markNone'], ['milestone', 'markMilestone'], ['checklist', 'markChecklist']]

  const open: ContextMenuItem = { id: 'open-detail', label: ct('open'), icon: <PanelRight className={icon} />, onSelect: () => p.onOpenDetail(node) }
  const play: ContextMenuItem = { id: 'play', label: locale === 'zh-CN' ? '播放' : 'Play', icon: <CirclePlay className={icon} />, onSelect: () => { if (asset) useAudioPlayerStore.getState().playTrack(trackFromAsset(asset)) } }
  if (readOnly) return note || group ? [] : [open, ...(sound ? [play] : [])]
  return [
    ...(note || group ? [] : [open]),
    ...(note || group || task ? [{ id: 'write', label: ct(note ? 'write' : 'rename'), icon: <PencilLine className={icon} />, onSelect: () => p.onWrite(node) }] : []),
    ...(sound ? [play] : []),
    ...(task ? [
      { id: 'toggle', label: ct(done ? 'notDone' : 'done'), icon: done ? <RotateCcw className={icon} /> : <Check className={icon} />, onSelect: () => p.onToggleTask(task) },
      { id: 'dispatch-agent', label: ct('handOver'), icon: <Bot className={icon} />, onSelect: () => p.onRunAgent(task) },
    ] : []),
    { id: 'send-to-agent', label: ct('ask'), icon: <Sparkles className={icon} />, onSelect: () => p.onSendToAgent(node) },
    { id: 'line-card', divider: true },
    ...(group ? [] : [{ id: 'connect', label: ct('connectTo'), icon: <Spline className={icon} />, onSelect: () => p.onConnect(node) }]),
    { id: 'duplicate', label: ct('duplicate'), icon: <Copy className={icon} />, onSelect: () => p.onDuplicate(node) },
    { id: 'collapse', label: ct(node.collapsed ? 'unfold' : 'fold'), icon: node.collapsed ? <ChevronsUpDown className={icon} /> : <ChevronsDownUp className={icon} />, onSelect: () => p.onToggleCollapse(node) },
    { id: 'line-look', divider: true },
    { id: 'color', label: ct('color'), swatches: {
      value: resolveNoteSwatch(node.color, node.kind)?.hex ?? '',
      options: [...(note ? [] : [{ value: '', label: ct('noColor') }]), ...CANVAS_SWATCHES.map(({ hex }) => ({ value: hex, label: getSwatchLabel(hex, locale) }))],
      onPick: (hex) => p.onColor(node, CANVAS_SWATCHES.find((swatch) => swatch.hex === hex)?.id ?? ''),
    } },
    ...(group ? [] : [{ id: 'variant', label: ct('mark'), icon: <Shapes className={icon} />, row: (close: () => void) => (
      <span className="flex gap-0.5">
        {marks.map(([value, label]) => <button key={value} type="button" role="menuitemradio" aria-checked={variant === value} aria-pressed={variant === value} className="weft-chip" data-size="sm" style={{ paddingInline: 8 }} data-testid={`canvas-mark-${value}`} onClick={(e) => { e.stopPropagation(); close(); if (variant !== value) p.onVariant(node, value) }}>{ct(label)}</button>)}
      </span>
    ) }]),
    { id: 'line-gone', divider: true },
    { id: 'delete', label: ct(note ? 'deleteNote' : group ? 'deleteGroup' : 'takeOff'), icon: <Trash2 className={icon} />, danger: true, onSelect: () => p.onDeleteNode(node) },
  ]
}

export function buildCanvasContextItems(p: CanvasContextBuilderParams): ContextMenuItem[] {
  if (p.node) return cardItems(p, p.node)
  const fit: ContextMenuItem = { id: 'center-fit', label: p.st('canvas.centerCanvas'), icon: <Maximize className={icon} />, onSelect: p.onFitView }
  if (p.readOnly) return [fit]
  return [
    { id: 'new-note', label: p.st('canvas.newNoteHere'), icon: <StickyNote className={icon} />, onSelect: () => p.onNewNote(p.worldX, p.worldY) },
    { id: 'new-task', label: p.st('canvas.newTaskHere'), icon: <SquareCheck className={icon} />, onSelect: () => p.onNewTask(p.worldX, p.worldY) },
    { id: 'mount-asset', label: p.st('canvas.mountAssetHere'), icon: <ImageIcon className={icon} />, onSelect: () => p.onOpenMountAsset(p.worldX, p.worldY) },
    { id: 'new-frame', label: p.st('canvas.newFrameHere'), icon: <Frame className={icon} />, onSelect: () => p.onNewFrame(p.worldX, p.worldY) },
    { id: 'div-fit', divider: true },
    fit,
  ]
}
