import { useRef, useState, type DragEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import type { CollectionDTO, ListCollectionsResponse } from '../../../api/types.gen'
import { TrashGlyph } from '../../../components/icons/places'
import { ContextMenu, useContextMenu } from '../../../components/ui/ContextMenu'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { dragNow, useDragSession } from '../dragSession'
import { swallow } from './swallow'
import { useEmptyTrash } from './useEmptyTrash'
import { useTrash } from './useTrash'
import { useTrashFolders } from './useTrashFolders'
import './trash.css'

/**
 * The trash at the foot of the side bar. It never scrolls away, and while something is in the air that can be thrown away, it
 * grows over the whole foot, so that nobody has to aim.
 */
export function TrashDock({ count = 0, active, readOnly }: { count?: number; active: boolean; readOnly: boolean }) {
  const zh = useI18n().locale === 'zh-CN'
  const navigate = useNavigate()
  const qc = useQueryClient()
  const trash = useTrash()
  const putFolders = useTrashFolders()
  const empty = useEmptyTrash()
  const menu = useContextMenu()
  const drag = useDragSession((s) => s.now)
  const zone = useRef<HTMLDivElement>(null)
  const rowRef = useRef<HTMLButtonElement>(null)
  const [over, setOver] = useState(false)
  const takes = Boolean(drag) && drag!.kind !== 'trashed' && !readOnly
  const many = drag ? drag.assetIds.length + drag.folderIds.length : 0

  const hold = (e: DragEvent) => {
    const now = dragNow()
    if (!now || now.kind === 'trashed' || readOnly) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    setOver(true)
  }
  const drop = (e: DragEvent) => {
    const now = dragNow()
    setOver(false)
    if (!now || now.kind === 'trashed' || readOnly) return
    e.preventDefault()
    e.stopPropagation()
    if (now.kind === 'assets') {
      swallow(e.clientX, e.clientY, zone.current?.querySelector('.weft-trash') ?? null, now.assetIds)
      void trash.put({ asset_ids: now.assetIds }, now.name)
      return
    }
    const all = qc.getQueriesData<ListCollectionsResponse>({ queryKey: queryKeys.vaultCollectionsAll }).flatMap(([, data]) => data?.items ?? [])
    const folders = now.folderIds.map((id) => all.find((c) => c.id === id)).filter((c): c is CollectionDTO => Boolean(c))
    void putFolders(folders, rowRef.current)
  }

  return (
    <>
      <button ref={rowRef} type="button" data-testid="left-rail-trash" data-drop-trash className="weft-rail-row" aria-current={active ? 'page' : undefined} onClick={() => navigate('/trash')} onContextMenu={(e) => menu.openMenu(e)}
        onDragOver={hold} onDrop={drop}>
        <TrashGlyph state={count > 0 ? 'full' : 'empty'} />
        <span className="weft-rail-name">{zh ? '回收站' : 'Trash'}</span>
        <span className="weft-rail-end">{count > 0 && <span className="weft-rail-count">{count.toLocaleString()}</span>}</span>
      </button>
      <div ref={zone} className="weft-trash-zone" data-testid="left-rail-trash-zone" data-drop-trash data-takes={takes || undefined} data-over={over || undefined} aria-hidden={!takes}
        onDragEnter={hold} onDragOver={hold} onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false) }} onDrop={drop}>
        <TrashGlyph size={34} state={over ? 'open' : count > 0 ? 'full' : 'empty'} />
        <span>{over
          ? zh ? `松手，移走${many > 1 ? ` ${many} 项` : ''}` : `Let go to trash ${many > 1 ? `${many} items` : 'it'}`
          : zh ? '拖到这里删除' : 'Drag here to delete'}</span>
      </div>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={zh ? '回收站操作' : 'Trash actions'} testId="trash-menu"
        items={[
          { id: 'open', label: zh ? '打开' : 'Open', onSelect: () => navigate('/trash') },
          { id: 'line', divider: true },
          { id: 'empty', label: zh ? '清空回收站…' : 'Empty the trash…', danger: true, disabled: readOnly || count === 0, onSelect: empty },
        ]} />
    </>
  )
}
