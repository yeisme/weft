import {
  CheckSquare,
  ChevronDown,
  Copy,
  ExternalLink,
  Frame,
  Image as ImageIcon,
  Layers,
  Maximize,
  Palette,
  Play,
  Sparkles,
  StickyNote,
  Trash2,
} from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import type { M13SpatialCopyKey } from '../../i18n/m13SpatialCopy'
import { translateM20Canvas } from '../../i18n/m20CanvasCopy'
import { useI18nStore } from '../../i18n'

export interface CanvasContextBuilderParams {
  worldX: number
  worldY: number
  node?: CanvasNodeDTO
  linkedTask?: TaskDTO
  readOnly: boolean
  st: (key: M13SpatialCopyKey, params?: Record<string, string | number>) => string
  onRunAgent: (task: TaskDTO) => void
  onSendToAgent?: (node: CanvasNodeDTO) => void
  onOpenDetail: (node: CanvasNodeDTO) => void
  onDuplicate: (node: CanvasNodeDTO) => void
  onToggleCollapse: (node: CanvasNodeDTO) => void
  onCycleColor: (node: CanvasNodeDTO) => void
  onCycleVariant?: (node: CanvasNodeDTO) => void
  onDeleteNode: (node: CanvasNodeDTO) => void
  onNewTask: (x: number, y: number) => void
  onNewNote: (x: number, y: number) => void
  onNewFrame: (x: number, y: number) => void
  onOpenMountAsset: (x: number, y: number) => void
  onFitView: () => void
}

export function buildCanvasContextItems(p: CanvasContextBuilderParams): ContextMenuItem[] {
  if (p.node) {
    const node = p.node
    const items: ContextMenuItem[] = []
    if (p.linkedTask && !p.readOnly) {
      items.push({
        id: 'dispatch-agent',
        label: p.st('canvas.dispatchAgent'),
        icon: <Play className="h-3.5 w-3.5" />,
        onSelect: () => p.onRunAgent(p.linkedTask!),
      })
    }
    if (p.onSendToAgent && !p.readOnly) {
      items.push({
        id: 'send-to-agent',
        label: p.st('canvas.sendToAgent'),
        icon: <Sparkles className="h-3.5 w-3.5" />,
        onSelect: () => p.onSendToAgent?.(node),
      })
    }
    if (node.kind !== 'note' && node.kind !== 'frame') {
      items.push({
        id: 'open-detail',
        label: p.st('canvas.openLinked'),
        icon: <ExternalLink className="h-3.5 w-3.5" />,
        onSelect: () => p.onOpenDetail(node),
      })
    }
    if (!p.readOnly) {
      items.push(
        {
          id: 'duplicate',
          label: p.st('canvas.duplicateNode'),
          icon: <Copy className="h-3.5 w-3.5" />,
          onSelect: () => p.onDuplicate(node),
        },
        {
          id: 'collapse',
          label: p.st('canvas.toggleCollapse'),
          icon: <ChevronDown className="h-3.5 w-3.5" />,
          onSelect: () => p.onToggleCollapse(node),
        },
        {
          id: 'color',
          label: p.st('canvas.changeColor'),
          icon: <Palette className="h-3.5 w-3.5" />,
          onSelect: () => p.onCycleColor(node),
        },
        ...(node.kind !== 'frame' && p.onCycleVariant
          ? [
              {
                id: 'variant',
                label: translateM20Canvas(useI18nStore.getState().locale, 'canvas.nodeVariantLabel'),
                icon: <Layers className="h-3.5 w-3.5" />,
                onSelect: () => p.onCycleVariant?.(node),
              },
            ]
          : []),
        { id: 'div-del', divider: true },
        {
          id: 'delete',
          label: p.st('canvas.deleteNode'),
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => p.onDeleteNode(node),
        },
      )
    }
    return items
  }

  const blank: ContextMenuItem[] = []
  if (!p.readOnly) {
    blank.push(
      {
        id: 'new-task',
        label: p.st('canvas.newTaskHere'),
        icon: <CheckSquare className="h-3.5 w-3.5" />,
        onSelect: () => p.onNewTask(p.worldX, p.worldY),
      },
      {
        id: 'new-note',
        label: p.st('canvas.newNoteHere'),
        icon: <StickyNote className="h-3.5 w-3.5" />,
        onSelect: () => p.onNewNote(p.worldX, p.worldY),
      },
      {
        id: 'new-frame',
        label: p.st('canvas.newFrameHere'),
        icon: <Frame className="h-3.5 w-3.5" />,
        onSelect: () => p.onNewFrame(p.worldX, p.worldY),
      },
      {
        id: 'mount-asset',
        label: p.st('canvas.mountAssetHere'),
        icon: <ImageIcon className="h-3.5 w-3.5" />,
        onSelect: () => p.onOpenMountAsset(p.worldX, p.worldY),
      },
      { id: 'div-fit', divider: true },
    )
  }
  blank.push({
    id: 'center-fit',
    label: p.st('canvas.centerCanvas'),
    icon: <Maximize className="h-3.5 w-3.5" />,
    onSelect: p.onFitView,
  })
  return blank
}
