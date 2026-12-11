import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { buildLibraryUrl } from '../../app/router'
import {
  createTagGroup,
  deleteTag,
  deleteTagGroup,
  mergeTags,
  renameTag,
  updateTagMeta,
  type TagWithPreviewDTO,
} from '../../api/endpoints/tags'
import { useI18n } from '../../i18n'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from '../vault/undoEvent'

export interface UseTagActionsOptions {
  invalidate?: () => void
  previewTagKey?: string | null
  onPreviewTagChange?: (key: string | null) => void
  onMergeConfirmed?: (source: string, target: string) => void
}

export function useTagActions(options: UseTagActionsOptions = {}) {
  const { t } = useI18n()
  const spt = useM18SpacesT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const pushToast = useUIStore((s) => s.pushToast)

  const { previewTagKey = null, onPreviewTagChange, onMergeConfirmed } = options

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
  }
  const refresh = options.invalidate ?? invalidate

  const notifyMerge = (sourceKey: string, targetKey: string) => {
    pushToast({
      tone: 'success',
      title: spt('tagMergeConfirmedToast', { source: sourceKey, target: targetKey }),
      description: spt('tagMergeConfirmedHint'),
    })
    onMergeConfirmed?.(sourceKey, targetKey)
  }

  const setPreviewKey = (next: string | null) => {
    onPreviewTagChange?.(next)
  }

  const handleCreateGroup = async (name: string, color: string) => {
    try {
      await createTagGroup({ name, color })
      refresh()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleDeleteGroup = async (groupId: string) => {
    await deleteTagGroup(groupId)
    refresh()
  }

  const handleDragMerge = async (sourceKey: string, targetKey: string) => {
    if (daemonReadonly || !sourceKey || !targetKey || sourceKey === targetKey) return
    try {
      const res = await mergeTags([sourceKey], targetKey)
      refresh()
      if (previewTagKey === sourceKey) setPreviewKey(targetKey)
      notifyMerge(sourceKey, targetKey)
      if (res.change_id) {
        setUndoBanner({ changeId: res.change_id, summary: `#${sourceKey} ⇒ #${targetKey}` })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const makeTagHandlers = (tag: TagWithPreviewDTO) => {
    const tagKey = tag.key
    const pinned = tag.pinned
    return {
      onOpenPreview: () => setPreviewKey(tagKey),
      onFilter: () => navigate(buildLibraryUrl({ q: `tag:${tagKey}` })),
      onChangeGroup: async (groupId: string) => {
        await updateTagMeta(tagKey, { group_id: groupId })
        refresh()
      },
      onChangeColor: async (hex: string) => {
        const previous = tag.color ?? ''
        await updateTagMeta(tagKey, { color: hex })
        refresh()
        emitWeftUndo({
          label: `#${tagKey}`,
          undo: async () => {
            await updateTagMeta(tagKey, { color: previous })
            refresh()
          },
          redo: async () => {
            await updateTagMeta(tagKey, { color: hex })
            refresh()
          },
        })
      },
      onTogglePin: async () => {
        const nextPinned = !pinned
        await updateTagMeta(tagKey, { pinned: nextPinned })
        refresh()
        emitWeftUndo({
          label: `#${tagKey}`,
          undo: async () => {
            await updateTagMeta(tagKey, { pinned: Boolean(pinned) })
            refresh()
          },
          redo: async () => {
            await updateTagMeta(tagKey, { pinned: nextPinned })
            refresh()
          },
        })
      },
      onRename: async (nextName: string) => {
        const res = await renameTag(tagKey, nextName)
        refresh()
        if (previewTagKey === tagKey) setPreviewKey(nextName)
        pushToast({ tone: 'success', title: t('tags.renamedToast', { count: res.affected }) })
        if (res.change_id) {
          setUndoBanner({ changeId: res.change_id, summary: `${tagKey} → ${nextName}` })
        }
      },
      onMerge: async (targetName: string) => {
        const res = await mergeTags([tagKey], targetName)
        refresh()
        if (previewTagKey === tagKey) setPreviewKey(targetName)
        notifyMerge(tagKey, targetName)
        if (res.change_id) {
          setUndoBanner({ changeId: res.change_id, summary: `${tagKey} ⇒ ${targetName}` })
        }
      },
      onDelete: async () => {
        const res = await deleteTag(tagKey)
        refresh()
        if (previewTagKey === tagKey) setPreviewKey(null)
        pushToast({ tone: 'success', title: t('tags.deletedToast', { count: res.affected }) })
        if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: `-#${tagKey}` })
      },
    }
  }

  return { invalidate, refresh, handleCreateGroup, handleDeleteGroup, handleDragMerge, makeTagHandlers }
}
