import { GitMerge, Images, PencilLine, Pin, PinOff, Trash2 } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { isOwnTag } from '../vault/place/tagWords'

export interface TagMenuActions {
  find: () => void
  pin: () => void
  edit: () => void
  merge: () => void
  remove: () => void
}

/** Everything that can be done with a tag, the same on the wall, in the index and in its details. */
export function tagMenu(tag: TagWithPreviewDTO, act: TagMenuActions, zh: boolean, readOnly: boolean): ContextMenuItem[] {
  const find: ContextMenuItem = { id: 'find', label: zh ? '在素材库里看' : 'Show in the library', icon: <Images size={15} />, onSelect: act.find }
  // What Weft sets by itself comes back by itself, so there is nothing to change about it.
  if (readOnly || !isOwnTag(tag.key)) return [find]
  return [
    find,
    { id: 'line-1', divider: true },
    { id: 'pin', label: tag.pinned ? (zh ? '取消置顶' : 'Unpin') : zh ? '置顶' : 'Pin', icon: tag.pinned ? <PinOff size={15} /> : <Pin size={15} />, onSelect: act.pin },
    { id: 'edit', label: zh ? '名称、颜色和分组…' : 'Name, colour and group…', icon: <PencilLine size={15} />, onSelect: act.edit },
    { id: 'merge', label: zh ? '合并到别的标签…' : 'Merge into another tag…', icon: <GitMerge size={15} />, onSelect: act.merge },
    { id: 'line-2', divider: true },
    { id: 'delete', label: zh ? '删除标签' : 'Delete the tag', icon: <Trash2 size={15} />, danger: true, onSelect: act.remove },
  ]
}
