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
  const notifyError = () => {
    pushToast({ tone: 'error', title: t('common.actionFailed') })
  }

  const notifyMerge = (sourceLabel: string, targetKey: string) => {
    pushToast({
      tone: 'success',
      title: spt('tagMergeConfirmedToast', { source: sourceLabel, target: targetKey }),
      description: spt('tagMergeConfirmedHint'),
    })
    onMergeConfirmed?.(sourceLabel, targetKey)
  }

  const setPreviewKey = (next: string | null) => {
    onPreviewTagChange?.(next)
  }

  const handleCreateGroup = async (name: string, color: string) => {
    try {
      await createTagGroup({ name, color })
      refresh()
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleDeleteGroup = async (groupId: string) => {
    try {
      await deleteTagGroup(groupId)
      refresh()
    } catch {
      notifyError()
    }
  }

  const handleMerge = async (sources: string[], targetKey: string) => {
    const unique = Array.from(new Set(sources.filter((s) => s && s !== targetKey)))
    if (daemonReadonly || !targetKey || unique.length === 0) return
    try {
      const res = await mergeTags(unique, targetKey)
      refresh()
      if (previewTagKey && unique.includes(previewTagKey)) setPreviewKey(targetKey)
      const label = unique.map((s) => `#${s}`).join(', ')
      notifyMerge(label, targetKey)
      if (res.change_id) {
        setUndoBanner({ changeId: res.change_id, summary: `${label} ⇒ #${targetKey}` })
      }
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleDragMerge = async (sourceKey: string, targetKey: string) => {
    await handleMerge([sourceKey], targetKey)
  }

  const makeTagHandlers = (tag: TagWithPreviewDTO) => {
    const tagKey = tag.key
    const pinned = tag.pinned
    return {
      onOpenPreview: () => setPreviewKey(tagKey),
      onFilter: () => navigate(buildLibraryUrl({ q: `tag:${tagKey}` })),
      onChangeGroup: async (groupId: string) => {
        try {
          await updateTagMeta(tagKey, { group_id: groupId })
          refresh()
        } catch {
          notifyError()
        }
      },
      onChangeColor: async (hex: string) => {
        const previous = tag.color ?? ''
        try {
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
        } catch {
          notifyError()
        }
      },
      onTogglePin: async () => {
        const nextPinned = !pinned
        try {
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
        } catch {
          notifyError()
        }
      },
      onRename: async (nextName: string) => {
        try {
          const res = await renameTag(tagKey, nextName)
          refresh()
          if (previewTagKey === tagKey) setPreviewKey(nextName)
          pushToast({ tone: 'success', title: t('tags.renamedToast', { count: res.affected }) })
          if (res.change_id) {
            setUndoBanner({ changeId: res.change_id, summary: `${tagKey} → ${nextName}` })
          }
        } catch {
          notifyError()
        }
      },
      onMerge: async (targetName: string) => {
        await handleMerge([tagKey], targetName)
      },
      onDelete: async () => {
        try {
          const res = await deleteTag(tagKey)
          refresh()
          if (previewTagKey === tagKey) setPreviewKey(null)
          pushToast({ tone: 'success', title: t('tags.deletedToast', { count: res.affected }) })
          if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: `-#${tagKey}` })
        } catch {
          notifyError()
        }
      },
    }
  }

  return {
    invalidate,
    refresh,
    handleCreateGroup,
    handleDeleteGroup,
    handleMerge,
    handleDragMerge,
    makeTagHandlers,
  }
}
