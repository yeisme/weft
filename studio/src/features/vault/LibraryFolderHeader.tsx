import { useMemo, useState, type DragEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, FolderInput, FolderOpen, FolderPlus, Home, Pencil, Trash2, Upload } from 'lucide-react'
import { addCollectionItem, createCollection, deleteCollection, patchCollection } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { CollectionDTO } from '../../api/types.gen'
import { buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { dispatchRegisterUndo } from '../../state/undoStore'
import { ASSET_ID_MIME, ASSET_IDS_MIME, decodeAssetIdsPayload, FOLDER_ID_MIME } from './dragPayload'
import { buildFolderTree, canReparentFolder, findFolderTreeNode, getDirectSubfolders, getFolderAncestors } from './folderTree'
import { ImportWizardModal } from './ImportWizardModal'
import { useImportWizardT } from './importWizardCopy'
import { LibrarySubfolderGrid } from './LibrarySubfolderGrid'

export interface LibraryFolderHeaderProps {
  folderId: string
  folders: CollectionDTO[]
  directAssetCount: number
  hasSearchQuery: boolean
  readOnly: boolean
  onImportHere: () => void
  onMutated: () => void
}

function readDraggedAssetIds(e: DragEvent): string[] {
  const multi = decodeAssetIdsPayload(e.dataTransfer.getData(ASSET_IDS_MIME))
  if (multi && multi.length > 0) return multi
  const single = e.dataTransfer.getData(ASSET_ID_MIME)
  return single ? [single] : []
}

export function LibraryFolderHeader({
  folderId,
  folders,
  directAssetCount,
  hasSearchQuery,
  readOnly,
  onImportHere,
  onMutated,
}: LibraryFolderHeaderProps) {
  const { t } = useI18n()
  const wt = useImportWizardT()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)
  const pushToast = useUIStore((s) => s.pushToast)

  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [importWizardOpen, setImportWizardOpen] = useState(false)

  const forest = useMemo(() => buildFolderTree(folders), [folders])
  const node = useMemo(() => findFolderTreeNode(forest, folderId), [forest, folderId])
  const ancestors = useMemo(() => getFolderAncestors(folders, folderId), [folders, folderId])
  const subfolders = useMemo(() => getDirectSubfolders(folders, folderId), [folders, folderId])
  const folder = node?.folder

  const invalidateCollections = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    onMutated()
  }

  const openEditModal = (target: CollectionDTO) =>
    openSmartFolderModal({ kind: 'folder', editingId: target.id, initialName: target.name, initialColor: target.color, parentId: target.parent_id ?? '' })

  const moveFolder = async (srcId: string, targetParentId: string) => {
    if (readOnly || !canReparentFolder(folders, srcId, targetParentId)) return
    const src = folders.find((f) => f.id === srcId)
    if (!src) return
    const prevParent = src.parent_id ?? ''
    try {
      await patchCollection(srcId, { parent_id: targetParentId })
      invalidateCollections()
      dispatchRegisterUndo({
        label: t('folder.movedToast', { name: src.name }),
        undo: async () => {
          await patchCollection(srcId, { parent_id: prevParent })
          invalidateCollections()
        },
        redo: async () => {
          await patchCollection(srcId, { parent_id: targetParentId })
          invalidateCollections()
        },
      })
      pushToast({
        tone: 'success',
        title: targetParentId
          ? t('folder.movedToast', { name: src.name })
          : t('folder.movedToRootToast', { name: src.name }),
      })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const dropIntoFolder = async (e: DragEvent, targetId: string, targetName: string) => {
    setDropTarget(null)
    if (readOnly) return
    const movedFolderId = draggingId || e.dataTransfer.getData(FOLDER_ID_MIME)
    if (movedFolderId) {
      e.preventDefault()
      setDraggingId(null)
      await moveFolder(movedFolderId, targetId)
      return
    }
    const assetIds = readDraggedAssetIds(e)
    if (assetIds.length === 0 || !targetId) return
    e.preventDefault()
    try {
      await Promise.all(assetIds.map((assetId) => addCollectionItem(targetId, assetId)))
      invalidateCollections()
      pushToast({ tone: 'success', title: t('library.droppedToFolder', { name: targetName }) })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const handleDragOverTarget = (e: DragEvent, targetId: string, allowAssets: boolean) => {
    if (readOnly) return
    const isFolderDrag = Boolean(draggingId) || e.dataTransfer.types.includes(FOLDER_ID_MIME)
    const isAssetDrag =
      allowAssets &&
      (e.dataTransfer.types.includes(ASSET_IDS_MIME) || e.dataTransfer.types.includes(ASSET_ID_MIME))
    if (isFolderDrag) {
      const srcId = draggingId || e.dataTransfer.getData(FOLDER_ID_MIME)
      if (srcId && !canReparentFolder(folders, srcId, targetId)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDropTarget(targetId || '__root__')
    } else if (isAssetDrag) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setDropTarget(targetId)
    }
  }

  const handleDeleteCurrent = async () => {
    if (!folder || readOnly) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setConfirmDelete(false)
    try {
      await deleteCollection(folder.id)
      invalidateCollections()
      let restoredId = ''
      dispatchRegisterUndo({
        label: `${t('folder.delete')}: ${folder.name}`,
        undo: async () => {
          const recreated = await createCollection({
            name: folder.name,
            kind: 'folder',
            parent_id: folder.parent_id || undefined,
            color: folder.color,
          })
          restoredId = recreated.id
          invalidateCollections()
        },
        redo: async () => {
          if (!restoredId) return
          await deleteCollection(restoredId)
          invalidateCollections()
        },
      })
      pushToast({ tone: 'success', title: t('folder.deletedToast', { name: folder.name }) })
      navigate(folder.parent_id ? buildLibraryUrl({ folder: folder.parent_id }) : '/library')
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  if (!folder) {
    if (folders.length === 0) return null
    return (
      <div
        data-testid="folder-not-found"
        className="mx-5 mt-3 flex items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3 text-xs"
      >
        <span className="text-[var(--ink-2)]">{t('folder.notFoundTitle')}</span>
        <Button size="xs" variant="secondary" onClick={() => navigate('/library')}>
          {t('folder.backToLibrary')}
        </Button>
      </div>
    )
  }

  const directCount = Math.max(directAssetCount, node?.directCount ?? 0)
  const totalRecursive = Math.max(directCount, node?.recursiveCount ?? directCount)

  return (
    <div data-testid="library-folder-header" className="mx-5 mt-3 shrink-0 space-y-2.5">
      <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-3.5 py-2.5 shadow-2xs">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--ink-3)]">
          <button
            type="button"
            data-testid="folder-breadcrumb-root"
            onClick={() => navigate('/library')}
            onDragOver={(e) => handleDragOverTarget(e, '', false)}
            onDragLeave={() => setDropTarget((cur) => (cur === '__root__' ? null : cur))}
            onDrop={(e) => void dropIntoFolder(e, '', t('folder.allAssetsRoot'))}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-0.5 transition-colors ${
              dropTarget === '__root__'
                ? 'bg-[var(--signal-bg)] text-[var(--signal)] ring-1 ring-[var(--signal)]'
                : 'hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <Home className="h-3 w-3" />
            <span>{t('folder.allAssetsRoot')}</span>
          </button>
          {ancestors.map((crumb, idx) => {
            const isCurrent = idx === ancestors.length - 1
            return (
              <span key={crumb.id} className="inline-flex items-center gap-1">
                <ChevronRight className="h-3 w-3 text-[var(--ink-3)]" />
                {isCurrent ? (
                  <span data-testid="folder-breadcrumb-current" className="px-1 font-medium text-[var(--ink)]">
                    {crumb.name}
                  </span>
                ) : (
                  <button
                    type="button"
                    data-testid={`folder-breadcrumb-${crumb.id}`}
                    onClick={() => navigate(buildLibraryUrl({ folder: crumb.id }))}
                    onDragOver={(e) => handleDragOverTarget(e, crumb.id, true)}
                    onDragLeave={() => setDropTarget((cur) => (cur === crumb.id ? null : cur))}
                    onDrop={(e) => void dropIntoFolder(e, crumb.id, crumb.name)}
                    className={`cursor-pointer rounded-[6px] px-1.5 py-0.5 transition-colors ${
                      dropTarget === crumb.id
                        ? 'bg-[var(--signal-bg)] text-[var(--signal)] ring-1 ring-[var(--signal)]'
                        : 'hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {crumb.name}
                  </button>
                )}
              </span>
            )
          })}
        </nav>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[var(--line)] bg-[var(--bg-well)]"
              style={folder.color ? { color: folder.color } : undefined}
            >
              <FolderOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[14px] font-semibold tracking-tight text-[var(--ink)]">
                {folder.name}
              </h2>
              <p className="font-mono text-[10.5px] tabular-nums text-[var(--ink-3)]">
                {t('folder.statsSummary', { direct: directCount, subs: subfolders.length, total: totalRecursive })}
              </p>
            </div>
          </div>

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="xs" variant="secondary" data-testid="folder-new-subfolder-btn" onClick={() => openSmartFolderModal({ kind: 'folder', parentId: folder.id })}>
                <FolderPlus className="h-3 w-3" />
                {t('folder.newSubfolder')}
              </Button>
              <Button size="xs" variant="secondary" data-testid="folder-import-btn" onClick={onImportHere}>
                <Upload className="h-3 w-3" />
                {t('folder.importHere')}
              </Button>
              <Button size="xs" variant="secondary" data-testid="folder-migrate-import-btn" onClick={() => setImportWizardOpen(true)}>
                <FolderInput className="h-3 w-3" />
                {wt('trigger')}
              </Button>
              <Button size="xs" variant="ghost" data-testid="folder-edit-btn" onClick={() => openEditModal(folder)}>
                <Pencil className="h-3 w-3" />
                {t('folder.rename')}
              </Button>
              <Button size="xs" variant={confirmDelete ? 'danger' : 'ghost'} data-testid="folder-delete-btn" onBlur={() => setConfirmDelete(false)} onClick={() => void handleDeleteCurrent()}>
                <Trash2 className="h-3 w-3" />
                {confirmDelete ? t('common.confirmDelete') : t('folder.delete')}
              </Button>
            </div>
          )}
        </div>
      </div>

      <LibrarySubfolderGrid
        subfolders={subfolders}
        forest={forest}
        readOnly={readOnly}
        dropTarget={dropTarget}
        onOpenFolder={(id) => navigate(buildLibraryUrl({ folder: id }))}
        onEditFolder={openEditModal}
        onDragStartFolder={setDraggingId}
        onDragEndFolder={() => { setDraggingId(null); setDropTarget(null) }}
        onDragOverFolder={(e, id) => handleDragOverTarget(e, id, true)}
        onDragLeaveFolder={(id) => setDropTarget((cur) => (cur === id ? null : cur))}
        onDropFolder={(e, id, name) => void dropIntoFolder(e, id, name)}
      />

      {directAssetCount === 0 && !hasSearchQuery && (
        <div
          data-testid="folder-empty-state"
          className="flex flex-col items-center justify-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)]/75 px-6 py-8 text-center"
        >
          <span
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-well)] text-[var(--ink-3)]"
            style={folder.color ? { color: folder.color } : undefined}
          >
            <FolderOpen className="h-4 w-4" />
          </span>
          <div className="text-sm font-medium text-[var(--ink)]">{t('folder.emptyTitle')}</div>
          <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-2)]">
            {subfolders.length > 0 ? t('folder.emptyWithSubsDesc') : t('folder.emptyDesc')}
          </p>
          {!readOnly && (
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              <Button size="sm" variant="primary" onClick={onImportHere}>
                <Upload className="h-3.5 w-3.5" />
                {t('folder.importHere')}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => openSmartFolderModal({ kind: 'folder', parentId: folder.id })}>
                <FolderPlus className="h-3.5 w-3.5" />
                {t('folder.newSubfolder')}
              </Button>
            </div>
          )}
        </div>
      )}
      {importWizardOpen && (
        <ImportWizardModal
          open
          onClose={() => setImportWizardOpen(false)}
          folders={folders}
          defaultCollectionId={folder.id}
          onImported={onMutated}
        />
      )}
    </div>
  )
}
