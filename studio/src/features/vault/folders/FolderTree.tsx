import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { ChevronRight, Ellipsis } from 'lucide-react'
import type { CollectionDTO } from '../../../api/types.gen'
import { FolderGlyph } from '../../../components/icons/places'
import { ContextMenu, useContextMenu } from '../../../components/ui/ContextMenu'
import { useI18n } from '../../../i18n'
import { FOLDER_ID_MIME, markInternalDragEnd, markInternalDragStart } from '../dragPayload'
import { beginDrag, useDragSession } from '../dragSession'
import { buildFolderTree, getFolderAncestorIds, type FolderTreeNode } from '../folderTree'
import { useTrashFolders } from '../trash/useTrashFolders'
import { enterWall } from '../useLibraryKeyboard'
import { byPlace } from './folderOrder'
import { useFolderTree } from './folderStore'
import { folderMenu } from './folderMenu'
import { FolderNameField } from './FolderNameField'
import { dragFolders } from './folderGhost'
import { useFolderActions } from './useFolderActions'
import { useFolderDrop } from './useFolderDrop'

export interface FolderTreeProps {
  folders: CollectionDTO[]
  activeId?: string
  readOnly: boolean
  /** `quiet` replaces the entry in the history: arrow keys walk through many folders. */
  onOpen: (id: string, quiet?: boolean) => void
  onImport?: (id: string) => void
}

interface Line { node: FolderTreeNode; open: boolean; after: string[] }

/** The rows that are on screen, from top to bottom. */
function linesOf(forest: readonly FolderTreeNode[], isOpen: (id: string) => boolean): Line[] {
  return forest.flatMap((node, i) => {
    const open = node.children.length > 0 && isOpen(node.folder.id)
    return [{ node, open, after: forest.slice(i + 1).map((n) => n.folder.id) }, ...(open ? linesOf(node.children, isOpen) : [])]
  })
}

/** The folders of the library as a tree that works like the one in the Finder: with the mouse, with the keyboard and by dragging. */
export function FolderTree({ folders, activeId, readOnly, onOpen, onImport }: FolderTreeProps) {
  const zh = useI18n().locale === 'zh-CN'
  const { open, marked, editing, setOpen, mark, edit } = useFolderTree()
  const actions = useFolderActions()
  const putInTrash = useTrashFolders()
  const drop = useFolderDrop(folders, actions, readOnly)
  const dragging = useDragSession((s) => s.now)
  const menu = useContextMenu<CollectionDTO[]>()
  const treeRef = useRef<HTMLDivElement>(null)
  const [focusId, setFocusId] = useState<string>()
  const typed = useRef({ text: '', at: 0 })
  const freshRef = useRef<string | null>(null)

  const forest = useMemo(() => buildFolderTree([...folders].sort(byPlace)), [folders])
  const above = useMemo(() => new Set(activeId ? getFolderAncestorIds(folders, activeId) : []), [activeId, folders])
  const lines = useMemo(() => linesOf(forest, (id) => open[id] ?? above.has(id)), [above, forest, open])
  const ids = lines.map((line) => line.node.folder.id)
  const tabStop = [focusId, activeId].find((id) => id && ids.includes(id)) ?? ids[0]

  const rowOf = (id: string) => treeRef.current?.querySelector<HTMLElement>(`[data-folder-row="${CSS.escape(id)}"]`)
  const focus = (id: string | undefined) => {
    if (!id) return
    setFocusId(id)
    rowOf(id)?.focus()
  }
  // The keyboard goes on from a folder that was just made, as soon as its row is there.
  useEffect(() => {
    const row = freshRef.current && rowOf(freshRef.current)
    if (row) { row.focus(); freshRef.current = null }
  })
  /** What an action on this row is about: all marked ones when it is one of them. */
  const meant = (folder: CollectionDTO) => (marked.includes(folder.id) ? folders.filter((c) => marked.includes(c.id)) : [folder])

  const onClick = (e: MouseEvent, folder: CollectionDTO) => {
    setFocusId(folder.id)
    if (e.metaKey || e.ctrlKey) return mark(marked.includes(folder.id) ? marked.filter((id) => id !== folder.id) : [...(marked.length ? marked : activeId && ids.includes(activeId) ? [activeId] : []), folder.id])
    if (e.shiftKey) {
      const [a, b] = [ids.indexOf(focusId ?? activeId ?? folder.id), ids.indexOf(folder.id)].sort((x, y) => x - y)
      return mark(ids.slice(Math.max(0, a), b + 1))
    }
    mark([])
    onOpen(folder.id)
  }

  const onKeyDown = (e: KeyboardEvent, line: Line) => {
    const { folder, children } = line.node
    const at = ids.indexOf(folder.id)
    const go = (id: string | undefined) => { if (id) { e.preventDefault(); mark([]); focus(id); onOpen(id, true) } }
    if ((e.metaKey || e.ctrlKey) && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault()
      e.stopPropagation()
      if (!readOnly) void putInTrash(meant(folder), e.currentTarget as HTMLElement)
      return
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'ArrowDown') return go(ids[at + 1])
    if (e.key === 'ArrowUp') return go(ids[at - 1])
    if (e.key === 'Home') return go(ids[0])
    if (e.key === 'End') return go(ids.at(-1))
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      if (children.length) return line.open ? go(children[0].folder.id) : setOpen([folder.id], true)
      // Nothing further in the list: on to what lies in it.
      return void enterWall()
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      return line.open ? setOpen([folder.id], false) : go(folder.parent_id || undefined)
    }
    if (e.key === 'Escape' && marked.length) { e.preventDefault(); return mark([]) }
    if ((e.key === 'Enter' || e.key === 'F2') && !readOnly) { e.preventDefault(); return edit({ id: folder.id }) }
    if (e.key === ' ') { e.preventDefault(); return onOpen(folder.id) }
    if (e.key.length === 1) {
      typed.current = { text: (e.timeStamp - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: e.timeStamp }
      const hit = [...lines.slice(at + 1), ...lines.slice(0, at + 1)].find((l) => l.node.folder.name.toLowerCase().startsWith(typed.current.text))
      if (hit) { e.stopPropagation(); go(hit.node.folder.id) }
    }
  }

  const onDragStart = (e: DragEvent, folder: CollectionDTO) => {
    if (readOnly) return e.preventDefault()
    const going = meant(folder)
    markInternalDragStart()
    e.dataTransfer.setData(FOLDER_ID_MIME, folder.id)
    e.dataTransfer.setData('text/plain', going.map((c) => c.name).join('\n'))
    e.dataTransfer.effectAllowed = 'all'
    dragFolders(e, going)
    beginDrag({ kind: 'folders', assetIds: [], folderIds: going.map((c) => c.id) })
  }

  const menuFor = (e: MouseEvent, folder: CollectionDTO) => { setFocusId(folder.id); menu.openMenu(e, meant(folder)) }
  const chosen = menu.menu.data ?? []
  const items = folderMenu(chosen, {
    open: () => onOpen(chosen[0].id),
    newInside: () => { setOpen([chosen[0].id], true); edit({ parentId: chosen[0].id }) },
    rename: () => edit({ id: chosen[0].id }),
    recolor: (color) => void actions.recolor(chosen, color),
    pin: (on) => void actions.pin(chosen.map((c) => c.id), on),
    toTop: () => void actions.move(folders, chosen.map((c) => c.id), ''),
    importHere: onImport && (() => onImport(chosen[0].id)),
    editRules: () => {},
    trash: () => void putInTrash(chosen, document.querySelector<HTMLElement>(`[data-folder-row="${CSS.escape(chosen[0].id)}"]`)),
  }, zh).filter((item) => !readOnly || item.id === 'open')

  const nameless = zh ? '未命名文件夹' : 'Untitled folder'
  const newRow = (parentId: string, depth: number) => editing && 'parentId' in editing && editing.parentId === parentId && (
    <div className="weft-rail-row" data-editing="" style={{ '--depth': depth } as CSSProperties}>
      <span className="weft-rail-twist" aria-hidden="true" />
      <FolderGlyph />
      <FolderNameField value="" onDone={(name) => {
        edit(null)
        void actions.create(name ?? nameless, parentId).then((made) => { if (made) { onOpen(made.id); setFocusId(made.id); freshRef.current = made.id } })
      }} />
    </div>
  )

  return (
    <div ref={treeRef} role="tree" aria-label={zh ? '文件夹' : 'Folders'} aria-multiselectable="true" data-folder-tree="" data-flat={forest.every((node) => !node.children.length) || undefined} data-dragging={dragging?.kind}>
      {lines.map((line) => {
        const { folder, children, depth } = line.node
        const here = folder.id === activeId
        const over = drop.spot?.id === folder.id ? drop.spot.at : undefined
        const renaming = editing && 'id' in editing && editing.id === folder.id
        const count = folder.deep_count ?? line.node.recursiveCount
        return <Fragment key={folder.id}>
          <div role="treeitem" tabIndex={folder.id === tabStop ? 0 : -1} aria-level={depth + 1} aria-selected={here || marked.includes(folder.id)}
            aria-expanded={children.length ? line.open : undefined} aria-current={here ? 'page' : undefined}
            data-testid={`left-rail-folder-${folder.id}`} data-folder-row={folder.id} data-drop-name={folder.name} data-marked={marked.includes(folder.id) || undefined} data-spot={over}
            data-lifted={(dragging?.kind === 'folders' && dragging.folderIds.includes(folder.id)) || undefined} data-editing={renaming || undefined}
            className="weft-rail-row" style={{ '--depth': depth } as CSSProperties} draggable={!readOnly && !renaming}
            onClick={(e) => !renaming && onClick(e, folder)} onKeyDown={(e) => !renaming && onKeyDown(e, line)} onContextMenu={(e) => menuFor(e, folder)}
            onDragStart={(e) => onDragStart(e, folder)} onDragEnd={markInternalDragEnd} {...drop.row(folder, { closed: children.length > 0 && !line.open, after: line.after })}>
            {children.length ? (
              <button type="button" tabIndex={-1} className="weft-rail-twist" data-testid={`left-rail-folder-toggle-${folder.id}`}
                aria-label={line.open ? (zh ? `收起「${folder.name}」` : `Close “${folder.name}”`) : zh ? `展开「${folder.name}」` : `Open “${folder.name}”`}
                onClick={(e) => {
                  e.stopPropagation()
                  // With ⌥ everything below goes along, as in the Finder.
                  const below = (n: FolderTreeNode): string[] => [n.folder.id, ...n.children.flatMap(below)]
                  setOpen(e.altKey ? below(line.node) : [folder.id], !line.open)
                }}>
                <ChevronRight size={11} strokeWidth={2.4} />
              </button>
            ) : <span className="weft-rail-twist" aria-hidden="true" />}
            <FolderGlyph color={folder.color} open={over === 'into' || line.open} />
            {renaming
              ? <FolderNameField value={folder.name} onDone={(name) => { edit(null); if (name) void actions.rename(folder, name); requestAnimationFrame(() => focus(folder.id)) }} />
              : <span className="weft-rail-name">{folder.name}</span>}
            {!renaming && (
              <span className="weft-rail-end">
                {count > 0 && <span className="weft-rail-count">{count.toLocaleString()}</span>}
                <button type="button" tabIndex={-1} className="weft-rail-more" aria-label={zh ? `「${folder.name}」的更多操作` : `More about “${folder.name}”`} aria-haspopup="menu" onClick={(e) => menuFor(e, folder)}><Ellipsis size={14} /></button>
              </span>
            )}
          </div>
          {/* A new subfolder is named right below its parent, a new folder at the end of the list. */}
          {newRow(folder.id, depth + 1)}
        </Fragment>
      })}
      {newRow('', 0)}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} items={items} onClose={menu.closeMenu} ariaLabel={zh ? '文件夹操作' : 'Folder actions'} testId="left-rail-context-menu" />
    </div>
  )
}
