import { useState, type DragEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getVaultFacets, listCollections } from '../api/endpoints/vault'
import type { CollectionDTO } from '../api/types.gen'
import { FolderGlyph, SmartFolderGlyph } from '../components/icons/places'
import { ContextMenu, useContextMenu } from '../components/ui/ContextMenu'
import { dragNow } from '../features/vault/dragSession'
import { folderMenu } from '../features/vault/folders/folderMenu'
import { useFolderTree } from '../features/vault/folders/folderStore'
import { useFolderActions } from '../features/vault/folders/useFolderActions'
import { canReparentFolder, getFolderAncestors } from '../features/vault/folderTree'
import { useTrashFolders } from '../features/vault/trash/useTrashFolders'
import { localizeSmartFolderName, useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { buildLibraryUrl, type LibraryUrlParams } from './router'
import { useWindowTitle } from './windowTitle'

export const IMPORT_HERE = 'weft:import-here'

/**
 * Where you are, as the title of the window: the way down to a folder, its name with everything that can be done to it, and how
 * much lies there. Dragging onto a part of the way moves things up.
 */
export function PlaceTitle({ url, fallback }: { url: LibraryUrlParams; fallback: string }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const openRules = useUIStore((s) => s.openSmartFolderModal)
  const actions = useFolderActions()
  const putInTrash = useTrashFolders()
  const menu = useContextMenu()
  const [over, setOver] = useState<string | null>(null)
  const { data: facets } = useQuery({ queryKey: queryKeys.vaultFacets, queryFn: ({ signal }) => getVaultFacets(signal), staleTime: 15_000 })
  const { data } = useQuery({ queryKey: queryKeys.vaultCollectionsAll, queryFn: ({ signal }) => listCollections(undefined, signal), staleTime: 20_000 })
  const all = data?.items ?? []
  const here = url.folder ? all.find((c) => c.id === url.folder) : url.q ? all.find((c) => c.kind === 'smart' && c.query_expr === url.q) : undefined

  const name = here?.kind === 'smart' ? localizeSmartFolderName(here, t) : here?.name
  useWindowTitle(name, 2)

  if (!here) {
    const count = url.q || url.folder ? undefined : url.view === 'unsorted' ? facets?.unfiled_count : url.sort === 'recent' ? undefined : facets?.total
    return <h1 className="weft-place"><span className="weft-place-name">{fallback}</span>{Boolean(count) && <small>{count!.toLocaleString()}</small>}</h1>
  }

  const smart = here.kind === 'smart'
  const way = smart ? [] : getFolderAncestors(all, here.id).slice(0, -1)
  const count = smart ? facets?.smart_folder_counts?.[here.id] : here.deep_count ?? here.item_count
  const takes = (id: string) => {
    const drag = dragNow()
    if (!drag || readOnly) return false
    return drag.kind === 'folders' ? drag.folderIds.every((folder) => canReparentFolder(all, folder, id)) : drag.kind === 'assets' && Boolean(id)
  }
  const crumb = (id: string, name: string, folder?: CollectionDTO) => (
    <span key={id || 'root'} className="weft-place-step">
      <button type="button" data-over={over === (id || 'root') || undefined} data-testid={id ? `place-step-${id}` : 'place-step-root'} onClick={() => navigate(id ? buildLibraryUrl({ folder: id }) : '/library')}
        onDragOver={(e: DragEvent) => { if (takes(id)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(id || 'root') } }} onDragLeave={() => setOver(null)}
        onDrop={(e: DragEvent) => {
          const drag = dragNow()
          setOver(null)
          if (!drag || !takes(id)) return
          e.preventDefault()
          e.stopPropagation()
          if (drag.kind === 'folders') void actions.move(all, drag.folderIds, id)
          else if (folder) void actions.file(drag.assetIds, folder, drag.from, e.altKey)
        }}>{name}</button>
      <ChevronRight size={12} strokeWidth={2.2} aria-hidden="true" />
    </span>
  )
  const rules = () => openRules({ kind: 'smart', editingId: here.id, initialName: here.name, initialQuery: here.query_expr || '', initialColor: here.color })
  const items = folderMenu([here], {
    open: () => {},
    newInside: () => { useFolderTree.getState().setOpen([here.id], true); useFolderTree.getState().edit({ parentId: here.id }) },
    rename: () => (smart ? rules() : useFolderTree.getState().edit({ id: here.id })),
    recolor: (color) => void actions.recolor([here], color),
    pin: (on) => void actions.pin([here.id], on),
    toTop: () => void actions.move(all, [here.id], ''),
    importHere: smart ? undefined : () => window.dispatchEvent(new CustomEvent(IMPORT_HERE)),
    editRules: rules,
    trash: () => void putInTrash([here], document.querySelector<HTMLElement>('[data-testid="place-menu"]')),
  }, zh).filter((item) => item.id !== 'open' && item.id !== 'line-0')

  return (
    <h1 className="weft-place" data-testid="place-title">
      {!smart && <span className="weft-place-way">{crumb('', t('nav.all'))}{way.map((folder) => crumb(folder.id, folder.name, folder))}</span>}
      <button type="button" className="weft-place-here" data-testid="place-menu" disabled={readOnly} aria-haspopup="menu" aria-expanded={menu.menu.open}
        onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.left, box.bottom + 5) }}>
        {smart ? <SmartFolderGlyph size={18} color={here.color} /> : <FolderGlyph size={18} color={here.color} open />}
        <span className="weft-place-name">{name}</span>
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      {Boolean(count) && <small>{count!.toLocaleString()}</small>}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} items={items} onClose={menu.closeMenu} ariaLabel={zh ? '文件夹操作' : 'Folder actions'} testId="place-menu-items" />
    </h1>
  )
}
