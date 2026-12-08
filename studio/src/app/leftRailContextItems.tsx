import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { FolderOpen, Pencil, Trash2 } from 'lucide-react'
import { createCollection, deleteCollection } from '../api/endpoints/vault'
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
    const items: ContextMenuItem[] = [
      {
        id: 'open',
        label: t('folder.open'),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => {
          navigate(
            col.kind === 'smart'
              ? buildLibraryUrl({ q: col.query_expr || undefined })
              : buildLibraryUrl({ folder: col.id }),
          )
          opts.onClosePeek?.()
        },
      },
    ]

    if (!daemonReadonly) {
      items.push(
        {
          id: 'rename',
          label: t('folder.rename'),
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () =>
            openSmartFolderModal({
              kind: col.kind === 'smart' ? 'smart' : 'folder',
              editingId: col.id,
              initialName: col.name,
              initialQuery: col.query_expr || '',
              initialColor: col.color,
            }),
        },
        { id: 'div-delete', divider: true },
        {
          id: 'delete',
          label: t('folder.delete'),
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => {
            const invalidate = () => {
              void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
              void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
            }
            void deleteCollection(col.id)
              .then(() => {
                invalidate()
                const displayName =
                  col.kind === 'smart' ? localizeSmartFolderName(col, t) : col.name
                let restoredId = ''
                dispatchRegisterUndo({
                  label: `${t('folder.delete')}: ${displayName}`,
                  undo: async () => {
                    const recreated = await createCollection({
                      name: col.name,
                      kind: col.kind === 'smart' ? 'smart' : 'folder',
                      query_expr: col.kind === 'smart' ? col.query_expr : undefined,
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
                if (opts.isLibrary && opts.activeFolderId === col.id) navigate('/library')
                pushToast({ tone: 'success', title: t('folder.deletedToast', { name: displayName }) })
              })
              .catch((err) => {
                pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
