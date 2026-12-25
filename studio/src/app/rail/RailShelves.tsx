import { useMemo, useState, type DragEvent, type MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { CollectionDTO, VaultFacetsResponse } from '../../api/types.gen'
import { FolderGlyph, SmartFolderGlyph } from '../../components/icons/places'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { FOLDER_ID_MIME, markInternalDragEnd, markInternalDragStart } from '../../features/vault/dragPayload'
import { beginDrag, dragNow, useDragSession } from '../../features/vault/dragSession'
import { dragFolders } from '../../features/vault/folders/folderGhost'
import { folderMenu } from '../../features/vault/folders/folderMenu'
import { byPin, byPlace } from '../../features/vault/folders/folderOrder'
import { useFolderTree } from '../../features/vault/folders/folderStore'
import { useFolderActions } from '../../features/vault/folders/useFolderActions'
import { getFolderAncestors } from '../../features/vault/folderTree'
import { useTrash } from '../../features/vault/trash/useTrash'
import { useTrashFolders } from '../../features/vault/trash/useTrashFolders'
import { localizeSmartFolderName, useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { buildLibraryUrl } from '../router'
import { RailRow } from './RailRow'
import { FolderThumbs } from './RailThumbs'

interface ShelfProps {
  /** Every folder and smart folder of the library. */
  all: CollectionDTO[]
  facets?: VaultFacetsResponse
  activeId?: string
  readOnly: boolean
}

const urlOf = (folder: CollectionDTO) => (folder.kind === 'smart' ? buildLibraryUrl({ q: folder.query_expr || undefined }) : buildLibraryUrl({ folder: folder.id }))

/**
 * A flat list of folders that can be put in order by dragging: the pinned ones, or the smart ones. Dropping a folder from
 * elsewhere on the pinned list pins it.
 */
function Shelf({ list, kind, all, facets, activeId, readOnly }: ShelfProps & { list: CollectionDTO[]; kind: 'pinned' | 'smart' }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const actions = useFolderActions()
  const trash = useTrash()
  const putInTrash = useTrashFolders()
  const dragging = useDragSession((s) => s.now)
  const openRules = useUIStore((s) => s.openSmartFolderModal)
  const menu = useContextMenu<CollectionDTO[]>()
  const [spot, setSpot] = useState<{ id: string; at: 'into' | 'before' | 'after' } | null>(null)
  const name = (folder: CollectionDTO) => (folder.kind === 'smart' ? localizeSmartFolderName(folder, t) : folder.name)

  /** Folders take what is dropped on them. Between two rows a folder is put in order, and pinned if it was not. */
  const spotFor = (e: DragEvent, folder: CollectionDTO) => {
    const drag = dragNow()
    if (!drag || readOnly) return null
    if (drag.kind !== 'folders') return folder.kind === 'smart' ? null : { id: folder.id, at: 'into' as const }
    if (drag.folderIds.includes(folder.id) || (kind === 'smart' && !drag.smart)) return null
    const box = e.currentTarget.getBoundingClientRect()
    return { id: folder.id, at: e.clientY < box.top + box.height / 2 ? ('before' as const) : ('after' as const) }
  }
  const place = (before?: string) => {
    const ids = dragNow()?.folderIds ?? []
    if (kind === 'pinned') void actions.pin(ids, true, before)
    else void actions.move(all, ids, '', before)
  }

  const chosen = menu.menu.data ?? []
  const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-testid="left-rail-${kind}-${CSS.escape(id)}"]`)
  const items = folderMenu(chosen, {
    open: () => navigate(urlOf(chosen[0])),
    newInside: () => { useFolderTree.getState().setOpen([chosen[0].id], true); useFolderTree.getState().edit({ parentId: chosen[0].id }) },
    rename: () => (chosen[0].kind === 'smart'
      ? openRules({ kind: 'smart', editingId: chosen[0].id, initialName: chosen[0].name, initialQuery: chosen[0].query_expr || '', initialColor: chosen[0].color })
      : useFolderTree.getState().edit({ id: chosen[0].id })),
    recolor: (color) => void actions.recolor(chosen, color),
    pin: (on) => void actions.pin(chosen.map((c) => c.id), on),
    toTop: () => void actions.move(all, chosen.map((c) => c.id), ''),
    editRules: () => openRules({ kind: 'smart', editingId: chosen[0].id, initialName: chosen[0].name, initialQuery: chosen[0].query_expr || '', initialColor: chosen[0].color }),
    trash: () => void putInTrash(chosen, rowOf(chosen[0].id)),
  }, zh).filter((item) => !readOnly || item.id === 'open')

  return (
    <>
      {list.map((folder, i) => {
        const smart = folder.kind === 'smart'
        const above = smart ? [] : getFolderAncestors(all, folder.id).slice(0, -1)
        const over = spot?.id === folder.id ? spot.at : undefined
        return (
          <RailRow key={folder.id} testId={`left-rail-${kind}-${folder.id}`} active={folder.id === activeId} spot={over} draggable={!readOnly} data-drop-name={smart ? undefined : folder.name}
            label={<>{kind === 'pinned' && above.length > 0 && <small>{above.at(-1)!.name} / </small>}{name(folder)}</>} title={[...above.map((c) => c.name), name(folder)].join(' / ')}
            icon={smart ? <SmartFolderGlyph color={folder.color} /> : <FolderGlyph color={folder.color} open={over === 'into'} />}
            thumbs={kind === 'pinned' ? <FolderThumbs folder={folder} /> : undefined}
            count={smart ? facets?.smart_folder_counts?.[folder.id] ?? folder.item_count : folder.deep_count ?? folder.item_count}
            onClick={() => navigate(urlOf(folder))} onContextMenu={(e: MouseEvent) => menu.openMenu(e, [folder])}
            onDragStart={(e) => {
              markInternalDragStart()
              e.dataTransfer.setData(FOLDER_ID_MIME, folder.id)
              e.dataTransfer.setData('text/plain', name(folder))
              e.dataTransfer.effectAllowed = 'all'
              dragFolders(e, [folder])
              beginDrag({ kind: 'folders', assetIds: [], folderIds: [folder.id], smart })
            }}
            onDragEnd={markInternalDragEnd}
            onDragOver={(e) => {
              const next = spotFor(e, folder)
              if (next) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move' }
              setSpot((was) => (was?.id === next?.id && was?.at === next?.at ? was : next))
            }}
            onDragLeave={() => setSpot(null)}
            onDrop={(e) => {
              const land = spotFor(e, folder)
              const drag = dragNow()
              setSpot(null)
              if (!land || !drag) return
              e.preventDefault()
              e.stopPropagation()
              if (drag.kind === 'assets') void actions.file(drag.assetIds, folder, drag.from, e.altKey)
              else if (drag.kind === 'trashed') void trash.restore({ asset_ids: drag.assetIds, folder_ids: drag.folderIds, into: folder })
              else place(land.at === 'before' ? folder.id : list[i + 1]?.id)
            }} />
        )
      })}
      {kind === 'pinned' && !readOnly && dragging?.kind === 'folders' && dragging.folderIds.some((id) => !all.find((c) => c.id === id)?.pinned) && (
        <div className="weft-rail-invite" data-testid="left-rail-pin-here" data-over={spot?.id === '' || undefined}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setSpot({ id: '', at: 'into' }) }} onDragLeave={() => setSpot(null)}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setSpot(null); place() }}>
          {zh ? '拖到这里置顶' : 'Drop here to pin'}
        </div>
      )}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} items={items} onClose={menu.closeMenu} ariaLabel={zh ? '文件夹操作' : 'Folder actions'} testId={`left-rail-${kind}-menu`} />
    </>
  )
}

/** Pinned folders and smart folders, right at hand. There is no heading until there is something under it. */
export function PinnedShelf(props: ShelfProps) {
  const zh = useI18n().locale === 'zh-CN'
  const list = useMemo(() => props.all.filter((c) => c.pinned).sort(byPin), [props.all])
  const carried = useDragSession((s) => s.now?.kind === 'folders')
  if (!list.length && !(carried && !props.readOnly)) return null
  return (
    <div className="weft-rail-group">
      <div className="weft-rail-heading"><span>{zh ? '置顶' : 'Pinned'}</span></div>
      <Shelf {...props} list={list} kind="pinned" />
    </div>
  )
}

export function SmartShelf(props: ShelfProps) {
  const list = useMemo(() => props.all.filter((c) => c.kind === 'smart').sort(byPlace), [props.all])
  return <Shelf {...props} list={list} kind="smart" />
}
