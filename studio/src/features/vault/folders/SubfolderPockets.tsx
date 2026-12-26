import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import type { CollectionDTO } from '../../../api/types.gen'
import { buildLibraryUrl } from '../../../app/router'
import { ContextMenu, useContextMenu } from '../../../components/ui/ContextMenu'
import { useI18n } from '../../../i18n'
import { FOLDER_ID_MIME, markInternalDragEnd, markInternalDragStart } from '../dragPayload'
import { beginDrag, useDragSession } from '../dragSession'
import { getDirectSubfolders } from '../folderTree'
import { useTrashFolders } from '../trash/useTrashFolders'
import { FolderPocket } from './FolderPocket'
import { dragFolders } from './folderGhost'
import { folderMenu } from './folderMenu'
import { byPlace } from './folderOrder'
import { useFolderTree } from './folderStore'
import { useFolderActions } from './useFolderActions'
import { useFolderDrop } from './useFolderDrop'

/** What the line under a folder says. */
export function folderNote(folder: CollectionDTO, below: number, zh: boolean): string {
  const count = folder.deep_count ?? folder.item_count
  return [zh ? `${count} 个素材` : `${count} item${count === 1 ? '' : 's'}`, below > 0 && (zh ? `${below} 个子文件夹` : `${below} folder${below === 1 ? '' : 's'}`)].filter(Boolean).join(' · ')
}

/** The folders inside the one on screen, in front of its assets. */
export function SubfolderPockets({ parentId, folders, readOnly }: { parentId: string; folders: readonly CollectionDTO[]; readOnly: boolean }) {
  const zh = useI18n().locale === 'zh-CN'
  const navigate = useNavigate()
  const actions = useFolderActions()
  const putInTrash = useTrashFolders()
  const drop = useFolderDrop(folders, actions, readOnly)
  const lifted = useDragSession((s) => (s.now?.kind === 'folders' ? s.now.folderIds : undefined))
  const menu = useContextMenu<CollectionDTO[]>()
  const inside = useMemo(() => getDirectSubfolders(folders, parentId).sort(byPlace), [folders, parentId])
  if (!inside.length) return null

  const chosen = menu.menu.data ?? []
  const items = folderMenu(chosen, {
    open: () => navigate(buildLibraryUrl({ folder: chosen[0].id })),
    newInside: () => { useFolderTree.getState().setOpen([chosen[0].id], true); useFolderTree.getState().edit({ parentId: chosen[0].id }) },
    rename: () => { if (chosen[0].parent_id) useFolderTree.getState().setOpen([chosen[0].parent_id], true); useFolderTree.getState().edit({ id: chosen[0].id }) },
    recolor: (color) => void actions.recolor(chosen, color),
    pin: (on) => void actions.pin(chosen.map((c) => c.id), on),
    toTop: () => void actions.move(folders, chosen.map((c) => c.id), ''),
    editRules: () => {},
    trash: () => void putInTrash(chosen, document.querySelector<HTMLElement>(`[data-testid="folder-card-${CSS.escape(chosen[0].id)}"]`)),
  }, zh).filter((item) => !readOnly || item.id === 'open')

  return (
    <div className="weft-pockets" data-testid="subfolder-pockets">
      {inside.map((folder) => {
        const below = getDirectSubfolders(folders, folder.id).length
        const { onDragOver, onDragLeave, onDrop } = drop.row(folder, { closed: false, whole: true })
        return (
          <FolderPocket key={folder.id} testId={`folder-card-${folder.id}`} data-drop-name={folder.name} name={folder.name} note={folderNote(folder, below, zh)} color={folder.color}
            label={`${zh ? '文件夹' : 'Folder'} ${folder.name}, ${folderNote(folder, below, zh)}`} pictures={(folder.preview_asset_ids ?? []).map((id) => resolveAssetMediaUrl(id))}
            over={drop.spot?.id === folder.id && drop.spot.at === 'into'} lifted={lifted?.includes(folder.id)}
            onOpen={() => navigate(buildLibraryUrl({ folder: folder.id }))} onContextMenu={(e) => menu.openMenu(e, [folder])} draggable={!readOnly}
            onKeyDown={(e) => { if (!readOnly && (e.metaKey || e.ctrlKey) && e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); void putInTrash([folder], e.currentTarget as HTMLElement) } }}
            onDragStart={(e) => {
              markInternalDragStart()
              e.dataTransfer.setData(FOLDER_ID_MIME, folder.id)
              e.dataTransfer.setData('text/plain', folder.name)
              e.dataTransfer.effectAllowed = 'all'
              dragFolders(e, [folder])
              beginDrag({ kind: 'folders', assetIds: [], folderIds: [folder.id] })
            }}
            onDragEnd={markInternalDragEnd} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop} />
        )
      })}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} items={items} onClose={menu.closeMenu} ariaLabel={zh ? '文件夹操作' : 'Folder actions'} testId="folder-card-menu" />
    </div>
  )
}
