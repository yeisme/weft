import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Pencil } from 'lucide-react'
import type { CollectionDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import { FOLDER_ID_MIME, markInternalDragEnd, markInternalDragStart } from './dragPayload'
import { extractFolderPreviewIds, FanningFolderCard, type CollectionWithPreviews } from './FanningFolderCard'
import { findFolderTreeNode, type FolderTreeNode } from './folderTree'

export interface LibrarySubfolderGridProps {
  subfolders: CollectionWithPreviews[]
  forest: readonly FolderTreeNode[]
  readOnly: boolean
  dropTarget: string | null
  onOpenFolder: (folderId: string) => void
  onEditFolder: (folder: CollectionDTO) => void
  onDragStartFolder: (folderId: string) => void
  onDragEndFolder: () => void
  onDragOverFolder: (e: DragEvent, folderId: string) => void
  onDragLeaveFolder: (folderId: string) => void
  onDropFolder: (e: DragEvent, folderId: string, folderName: string) => void
}

export function LibrarySubfolderGrid({
  subfolders,
  forest,
  readOnly,
  dropTarget,
  onOpenFolder,
  onEditFolder,
  onDragStartFolder,
  onDragEndFolder,
  onDragOverFolder,
  onDragLeaveFolder,
  onDropFolder,
}: LibrarySubfolderGridProps) {
  const { t } = useI18n()
  const gc = useGalleryCraftT()
  const [justDroppedId, setJustDroppedId] = useState<string | null>(null)
  const dropTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (dropTimerRef.current !== null) window.clearTimeout(dropTimerRef.current)
    }
  }, [])

  if (subfolders.length === 0) return null

  return (
    <div className="@container space-y-1.5">
      <div className="px-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
        {t('folder.subfoldersTitle')} ({subfolders.length})
      </div>
      <div className="grid grid-cols-2 gap-2.5 @min-[470px]:grid-cols-3 @min-[630px]:grid-cols-4 @min-[790px]:grid-cols-5">
        {subfolders.map((sub) => {
          const subNode = findFolderTreeNode(forest, sub.id)
          const subDrop = dropTarget === sub.id
          const itemCountLabel = t('common.itemsCount', {
            count: subNode?.recursiveCount ?? sub.item_count,
          })
          const subDirSuffix =
            (subNode?.subfolderCount ?? 0) > 0
              ? ` · ${gc('folder.dirsShort', { count: subNode!.subfolderCount })}`
              : ''

          return (
            <FanningFolderCard
              key={sub.id}
              testId={`folder-card-${sub.id}`}
              name={sub.name}
              subtitle={`${itemCountLabel}${subDirSuffix}`}
              color={sub.color}
              previewAssetIds={extractFolderPreviewIds(sub)}
              draggable={!readOnly}
              dropActive={subDrop}
              justDropped={justDroppedId === sub.id}
              onClick={() => onOpenFolder(sub.id)}
              onDragStart={(e) => {
                if (readOnly) return
                markInternalDragStart()
                onDragStartFolder(sub.id)
                e.dataTransfer.setData(FOLDER_ID_MIME, sub.id)
                e.dataTransfer.setData('text/plain', sub.name)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => {
                markInternalDragEnd()
                onDragEndFolder()
              }}
              onDragOver={(e) => onDragOverFolder(e, sub.id)}
              onDragLeave={() => onDragLeaveFolder(sub.id)}
              onDrop={(e) => {
                setJustDroppedId(sub.id)
                if (dropTimerRef.current !== null) window.clearTimeout(dropTimerRef.current)
                dropTimerRef.current = window.setTimeout(() => {
                  setJustDroppedId(null)
                  dropTimerRef.current = null
                }, 280)
                onDropFolder(e, sub.id, sub.name)
              }}
              trailingAction={
                !readOnly ? (
                  <button
                    type="button"
                    aria-label={t('folder.rename')}
                    onClick={(e) => {
                      e.stopPropagation()
                      onEditFolder(sub)
                    }}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--ink-3)] opacity-0 transition-opacity hover:bg-[var(--bg-well)] hover:text-[var(--ink)] group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                ) : undefined
              }
            />
          )
        })}
      </div>
    </div>
  )
}
