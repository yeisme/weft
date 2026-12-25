import { ArrowUpToLine, CornerLeftUp, FolderInput, FolderPlus, Palette, PencilLine, Pin, PinOff, SlidersHorizontal, Upload } from 'lucide-react'
import type { CollectionDTO } from '../../../api/types.gen'
import { TrashGlyph } from '../../../components/icons/places'
import type { ContextMenuItem } from '../../../components/ui/ContextMenu'
import { FOLDER_COLORS } from './folderColors'

export interface FolderMenuActions {
  open: () => void
  newInside: () => void
  rename: () => void
  recolor: (color: string) => void
  pin: (on: boolean) => void
  toTop: () => void
  importHere?: () => void
  editRules: () => void
  trash: () => void
}

/** The menu of one folder, or of several that are marked. */
export function folderMenu(folders: readonly CollectionDTO[], act: FolderMenuActions, zh: boolean): ContextMenuItem[] {
  const [first] = folders
  if (!first) return []
  const many = folders.length > 1
  const smart = folders.every((c) => c.kind === 'smart')
  const pinned = folders.every((c) => c.pinned)
  const color = folders.every((c) => c.color === first.color) ? first.color ?? '' : undefined
  const list: (ContextMenuItem | false)[] = [
    !many && { id: 'open', label: zh ? '打开' : 'Open', icon: <FolderInput size={15} />, onSelect: act.open },
    !many && !smart && { id: 'new-subfolder', label: zh ? '新建子文件夹' : 'New folder inside', icon: <FolderPlus size={15} />, onSelect: act.newInside },
    !many && !smart && Boolean(act.importHere) && { id: 'import', label: zh ? '导入到这里…' : 'Import into it…', icon: <Upload size={15} />, onSelect: act.importHere },
    !many && { id: 'line-1', divider: true },
    !many && { id: 'rename', label: zh ? '重命名' : 'Rename', icon: <PencilLine size={15} />, shortcut: '↩', onSelect: act.rename },
    !many && smart && { id: 'rules', label: zh ? '修改条件…' : 'Change the rules…', icon: <SlidersHorizontal size={15} />, onSelect: act.editRules },
    { id: 'pin', label: pinned ? (zh ? '取消置顶' : 'Unpin') : zh ? '置顶' : 'Pin', icon: pinned ? <PinOff size={15} /> : <Pin size={15} />, onSelect: () => act.pin(!pinned) },
    !smart && folders.some((c) => c.parent_id) && { id: 'move-root', label: zh ? '移到最外层' : 'Move to the top level', icon: many ? <ArrowUpToLine size={15} /> : <CornerLeftUp size={15} />, onSelect: act.toTop },
    {
      id: 'colors', label: zh ? '颜色' : 'Colour', icon: <Palette size={15} />,
      swatches: { value: color, options: FOLDER_COLORS.map((c) => ({ value: c.hex, label: zh ? c.zh : c.en })), onPick: act.recolor },
    },
    { id: 'line-2', divider: true },
    { id: 'delete', label: many ? (zh ? `把 ${folders.length} 个文件夹移到回收站` : `Move ${folders.length} folders to the trash`) : zh ? '移到回收站' : 'Move to the trash', icon: <TrashGlyph size={16} />, shortcut: '⌘⌫', danger: true, onSelect: act.trash },
  ]
  return list.filter((item): item is ContextMenuItem => Boolean(item))
}
