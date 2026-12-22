import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { CornerLeftUp, FolderOpen, FolderPlus, Pencil, Trash2 } from 'lucide-react'
import { createCollection, deleteCollection, patchCollection } from '../api/endpoints/vault'
import { formatActionError } from '../api/errorMessage'
import type { CollectionDTO } from '../api/types.gen'
import { useContextMenu, type ContextMenuItem } from '../components/ui/ContextMenu'
import { localizeSmartFolderName, useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { dispatchRegisterUndo } from '../state/undoStore'
import { buildLibraryUrl } from './router'

export function useLeftRailCollectionMenu(opts: {
  isLibrary: boolean
  activeFolderId?: string
  onClosePeek?: () => void
}) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)
  const pushToast = useUIStore((s) => s.pushToast)
  const ctxMenu = useContextMenu<CollectionDTO>()

  const contextItems = useMemo<ContextMenuItem[]>(() => {
    const col = ctxMenu.menu.data
    if (!col) return []
    const isSmart = col.kind === 'smart'
    const invalidate = () => {
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    }
    const items: ContextMenuItem[] = [
      {
        id: 'open',
        label: t('folder.open'),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => {
          navigate(
            isSmart
              ? buildLibraryUrl({ q: col.query_expr || undefined })
              : buildLibraryUrl({ folder: col.id }),
          )
          opts.onClosePeek?.()
        },
      },
    ]

    if (!daemonReadonly) {
      if (!isSmart) {
        items.push({
          id: 'new-subfolder',
          label: t('folder.newSubfolder'),
          icon: <FolderPlus className="h-3.5 w-3.5" />,
          onSelect: () =>
            openSmartFolderModal({
              kind: 'folder',
              parentId: col.id,
            }),
        })
      }
      items.push({
        id: 'rename',
        label: t('folder.rename'),
        icon: <Pencil className="h-3.5 w-3.5" />,
        onSelect: () =>
          openSmartFolderModal({
            kind: isSmart ? 'smart' : 'folder',
            editingId: col.id,
            initialName: col.name,
            initialQuery: col.query_expr || '',
            initialColor: col.color,
            parentId: isSmart ? undefined : (col.parent_id ?? ''),
          }),
      })
      if (!isSmart && col.parent_id) {
        const prevParent = col.parent_id
        items.push({
          id: 'move-root',
          label: t('folder.moveToRoot'),
          icon: <CornerLeftUp className="h-3.5 w-3.5" />,
          onSelect: () => {
            void patchCollection(col.id, { parent_id: '' })
              .then(() => {
                invalidate()
                dispatchRegisterUndo({
                  label: t('folder.movedToRootToast', { name: col.name }),
                  undo: async () => {
                    await patchCollection(col.id, { parent_id: prevParent })
                    invalidate()
                  },
                  redo: async () => {
                    await patchCollection(col.id, { parent_id: '' })
                    invalidate()
                  },
                })
                pushToast({ tone: 'success', title: t('folder.movedToRootToast', { name: col.name }) })
              })
              .catch((err) => {
                pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
              })
          },
        })
      }
      items.push(
        { id: 'div-delete', divider: true },
        {
          id: 'delete',
          label: t('folder.delete'),
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => {
            void deleteCollection(col.id)
              .then(() => {
                invalidate()
                const displayName = isSmart ? localizeSmartFolderName(col, t) : col.name
                let restoredId = ''
                dispatchRegisterUndo({
                  label: `${t('folder.delete')}: ${displayName}`,
                  undo: async () => {
                    const recreated = await createCollection({
                      name: col.name,
                      kind: isSmart ? 'smart' : 'folder',
                      parent_id: isSmart ? undefined : col.parent_id || undefined,
                      query_expr: isSmart ? col.query_expr : undefined,
                      color: col.color,
                    })
                    restoredId = recreated.id
                    invalidate()
                  },
                  redo: async () => {
                    if (!restoredId) return
                    await deleteCollection(restoredId)
                    invalidate()
                  },
                })
                if (opts.isLibrary && opts.activeFolderId === col.id) {
                  navigate(col.parent_id ? buildLibraryUrl({ folder: col.parent_id }) : '/library')
                }
                pushToast({ tone: 'success', title: t('folder.deletedToast', { name: displayName }) })
              })
              .catch((err) => {
                pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
              })
          },
        },
      )
    }

    return items
  }, [
    ctxMenu.menu.data,
    daemonReadonly,
    navigate,
    openSmartFolderModal,
    opts,
    pushToast,
    qc,
    t,
  ])

  return { ctxMenu, contextItems }
}
