import { useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import { ChevronDown, ChevronRight, Folder, FolderOpen, Plus } from 'lucide-react'
import type { CollectionDTO } from '../api/types.gen'
import { FolderPocket } from '../components/tactile/FolderPocket'
import { useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'
import {
  ASSET_ID_MIME,
  ASSET_IDS_MIME,
  FOLDER_ID_MIME,
  markInternalDragEnd,
  markInternalDragStart,
} from '../features/vault/dragPayload'
import { extractFolderPreviewIds } from '../features/vault/FanningFolderCard'
import { useNextLook } from '../look/nextLook'
import {
  buildFolderTree,
  canReparentFolder,
  getFolderAncestorIds,
  type FolderTreeNode,
} from '../features/vault/folderTree'

const EXPANDED_STORAGE_KEY = 'weft-expanded-folders'
const ROOT_COLLAPSE_LIMIT = 8

function loadExpandedIds(): Record<string, boolean> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(EXPANDED_STORAGE_KEY) : null
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) {
      return Object.fromEntries(parsed.filter((v): v is string => typeof v === 'string').map((id) => [id, true]))
    }
  } catch {
    // Ignore storage read errors.
  }
  return {}
}

function saveExpandedIds(map: Record<string, boolean>): void {
  try {
    const ids = Object.entries(map).filter(([, open]) => open).map(([id]) => id)
    localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify(ids))
  } catch {
    // Ignore storage write errors.
  }
}

export interface LeftRailFolderTreeProps {
  folders: CollectionDTO[]
  activeFolderId?: string
  isLibrary: boolean
  daemonReadonly: boolean
  onSelectFolder: (folderId: string) => void
  onCreateSubfolder: (parentId: string) => void
  onOpenContextMenu: (e: MouseEvent, item: CollectionDTO) => void
  onFolderDrop: (e: DragEvent, folderId: string, folderName: string) => void
  onFolderMove?: (folderId: string, targetParentId: string) => void
}

export function LeftRailFolderTree({
  folders,
  activeFolderId,
  isLibrary,
  daemonReadonly,
  onSelectFolder,
  onCreateSubfolder,
  onOpenContextMenu,
  onFolderDrop,
  onFolderMove,
}: LeftRailFolderTreeProps) {
  const { t } = useI18n()
  const st = useShellT()
  const next = useNextLook()
  const [expanded, setExpanded] = useState<Record<string, boolean>>(loadExpandedIds)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(null)
  const [showAllRoots, setShowAllRoots] = useState(false)
  const expandTimerRef = useRef<number | null>(null)

  const forest = useMemo(() => buildFolderTree(folders), [folders])
  const autoExpandedIds = useMemo(
    () => new Set(activeFolderId ? getFolderAncestorIds(folders, activeFolderId) : []),
    [activeFolderId, folders],
  )

  const visibleRoots =
    showAllRoots || forest.length <= ROOT_COLLAPSE_LIMIT ? forest : forest.slice(0, ROOT_COLLAPSE_LIMIT)

  const isExpanded = (id: string) => Boolean(expanded[id] || autoExpandedIds.has(id))

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = { ...prev, [id]: !isExpanded(id) }
      saveExpandedIds(next)
      return next
    })
  }

  const clearAutoExpandTimer = () => {
    if (expandTimerRef.current !== null) {
      window.clearTimeout(expandTimerRef.current)
      expandTimerRef.current = null
    }
  }

  const hasAssetPayload = (e: DragEvent) =>
    e.dataTransfer.types.includes(ASSET_IDS_MIME) || e.dataTransfer.types.includes(ASSET_ID_MIME)

  const hasFolderPayload = (e: DragEvent) =>
    Boolean(draggingFolderId) || e.dataTransfer.types.includes(FOLDER_ID_MIME)

  const renderNode = (node: FolderTreeNode) => {
    const { folder, children, depth, directCount, recursiveCount } = node
    const hasChildren = children.length > 0
    const open = isExpanded(folder.id)
    const active = isLibrary && activeFolderId === folder.id
    const dropActive = dropTargetId === folder.id
    const indentPx = Math.min(depth, 5) * 14

    return (
      <div key={folder.id} className="space-y-0.5">
        <div
          className="group relative flex items-center"
          style={{ paddingLeft: `${indentPx}px` }}
        >
          <button
            type="button"
            data-testid={`left-rail-folder-${folder.id}`}
            aria-current={active ? 'page' : undefined}
            data-drop-active={dropActive || undefined}
            draggable={!daemonReadonly}
            onDragStart={(e) => {
              if (daemonReadonly) return
              markInternalDragStart()
              setDraggingFolderId(folder.id)
              e.dataTransfer.setData(FOLDER_ID_MIME, folder.id)
              e.dataTransfer.setData('text/plain', folder.name)
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragEnd={() => {
              markInternalDragEnd()
              setDraggingFolderId(null)
              setDropTargetId(null)
              clearAutoExpandTimer()
            }}
            onClick={() => onSelectFolder(folder.id)}
            onContextMenu={(e) => onOpenContextMenu(e, folder)}
            onDragOver={(e) => {
              if (daemonReadonly) return
              if (hasFolderPayload(e)) {
                const draggedId = draggingFolderId || e.dataTransfer.getData(FOLDER_ID_MIME)
                if (draggedId && !canReparentFolder(folders, draggedId, folder.id)) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                setDropTargetId(folder.id)
              } else if (hasAssetPayload(e)) {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'copy'
                setDropTargetId(folder.id)
              } else {
                return
              }
              if (hasChildren && !open && expandTimerRef.current === null) {
                expandTimerRef.current = window.setTimeout(() => {
                  setExpanded((prev) => {
                    const next = { ...prev, [folder.id]: true }
                    saveExpandedIds(next)
                    return next
                  })
                  expandTimerRef.current = null
                }, 550)
              }
            }}
            onDragLeave={() => {
              clearAutoExpandTimer()
              setDropTargetId((cur) => (cur === folder.id ? null : cur))
            }}
            onDrop={(e) => {
              clearAutoExpandTimer()
              setDropTargetId(null)
              if (daemonReadonly) return
              const draggedFolder = draggingFolderId || e.dataTransfer.getData(FOLDER_ID_MIME)
              if (draggedFolder) {
                e.preventDefault()
                setDraggingFolderId(null)
                if (canReparentFolder(folders, draggedFolder, folder.id)) {
                  onFolderMove?.(draggedFolder, folder.id)
                }
                return
              }
              onFolderDrop(e, folder.id, folder.name)
            }}
            className={`weft-rail-row flex h-[30px] min-w-0 flex-1 items-center justify-between gap-1.5 rounded-[var(--radius-control,10px)] border px-2 text-left text-[12px] cursor-pointer ${
              dropActive
                ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)] ring-1 ring-[var(--signal)]'
                : active
                  ? 'border-[var(--line)] bg-[var(--bg-surface)] font-medium text-[var(--ink)] shadow-[var(--shadow-card)]'
                  : 'border-transparent text-[var(--ink-2)]'
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {hasChildren ? (
                <span
                  role="button"
                  tabIndex={-1}
                  data-testid={`left-rail-folder-toggle-${folder.id}`}
                  aria-label={open ? t('folder.collapse') : t('folder.expand')}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleExpand(folder.id)
                  }}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
                >
                  {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                </span>
              ) : (
                <span className="h-4 w-3 shrink-0" aria-hidden="true" />
              )}
              {next ? <FolderPocket ids={extractFolderPreviewIds(folder)} color={folder.color} open={dropActive} /> : <span
                className="shrink-0"
                style={folder.color ? { color: folder.color } : undefined}
              >
                {active || (hasChildren && open) ? (
                  <FolderOpen className="h-3.5 w-3.5" />
                ) : (
                  <Folder className="h-3.5 w-3.5" />
                )}
              </span>}
              <span className="truncate">{folder.name}</span>
            </span>

            <span className="flex shrink-0 items-center gap-1">
              {!daemonReadonly && (
                <span
                  role="button"
                  tabIndex={-1}
                  data-testid={`left-rail-folder-add-${folder.id}`}
                  title={t('folder.newSubfolder')}
                  aria-label={t('folder.newSubfolder')}
                  onClick={(e) => {
                    e.stopPropagation()
                    onCreateSubfolder(folder.id)
                  }}
                  className="hidden h-4 w-4 items-center justify-center rounded-[4px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] group-hover:flex"
                >
                  <Plus className="h-3 w-3" />
                </span>
              )}
              <span
                title={
                  recursiveCount > directCount
                    ? t('folder.statsSummary', {
                        direct: directCount,
                        subs: node.subfolderCount,
                        total: recursiveCount,
                      })
                    : undefined
                }
                className={`shrink-0 rounded-full px-1.5 py-px font-mono text-[10px] tabular-nums ${
                  active ? 'bg-[var(--bg-well)] text-[var(--ink-2)]' : 'text-[var(--ink-3)]'
                }`}
              >
                {recursiveCount.toLocaleString()}
              </span>
            </span>
          </button>
        </div>

        {hasChildren && open && (
          <div className="space-y-0.5">{children.map((child) => renderNode(child))}</div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-0.5">
      {draggingFolderId && canReparentFolder(folders, draggingFolderId, '') && (
        <div
          data-testid="left-rail-folder-root-drop"
          onDragOver={(e) => {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropTargetId('__root__')
          }}
          onDragLeave={() => setDropTargetId((cur) => (cur === '__root__' ? null : cur))}
          onDrop={(e) => {
            e.preventDefault()
            setDropTargetId(null)
            const dragged = draggingFolderId || e.dataTransfer.getData(FOLDER_ID_MIME)
            setDraggingFolderId(null)
            if (dragged && canReparentFolder(folders, dragged, '')) {
              onFolderMove?.(dragged, '')
            }
          }}
          className={`mb-1 rounded-[8px] border px-2.5 py-1.5 text-center text-[11px] font-medium transition-colors ${
            dropTargetId === '__root__'
              ? 'border-[var(--signal)] bg-[var(--signal-bg)] text-[var(--signal)]'
              : 'border-[var(--line-strong)] bg-[var(--bg-well)] text-[var(--ink-2)]'
          }`}
        >
          {t('folder.rootDropHint')}
        </div>
      )}
      {visibleRoots.map((node) => renderNode(node))}
      {forest.length > ROOT_COLLAPSE_LIMIT && (
        <button
          type="button"
          onClick={() => setShowAllRoots((v) => !v)}
          className="w-full px-2 py-1 text-left text-[11px] text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
        >
          {showAllRoots
            ? st('showFewerItems')
            : st('showAllItems', { count: forest.length })}
        </button>
      )}
    </div>
  )
}
