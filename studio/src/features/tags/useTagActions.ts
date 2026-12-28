import { useQueryClient } from '@tanstack/react-query'
import {
  createTagGroup, deleteTag, deleteTagGroup, mergeTags, renameTag, updateTagMeta, type TagWithPreviewDTO,
} from '../../api/endpoints/tags'
import { formatActionError } from '../../api/errorMessage'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from '../vault/undoEvent'
import type { TagDraft } from './TagForm'

type Look = Partial<Omit<TagDraft, 'name'> & { pinned: boolean }>

/** Every change to a tag. What fails is said, and what was done can be undone. `onGone` hears of a tag that has another name now, or none. */
export function useTagActions(onGone?: (key: string, now: string | null) => void) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const { pushToast, setUndoBanner } = useUIStore.getState()

  const refresh = () => {
    for (const queryKey of [queryKeys.tags, queryKeys.vaultFacets, queryKeys.vaultAssetsAll]) void qc.invalidateQueries({ queryKey })
  }
  const run = async (work: () => Promise<void>) => {
    try { await work() } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
    refresh()
  }
  const told = (title: string, changeId: string | undefined, summary: string) => {
    pushToast({ tone: 'success', title })
    if (changeId) setUndoBanner({ changeId, summary })
  }

  /** Its colour, its group, whether it is pinned: one step to undo. */
  const change = (tag: TagWithPreviewDTO, next: Look) => run(async () => {
    const all = { color: tag.color ?? '', group_id: tag.group_id ?? '', pinned: Boolean(tag.pinned) }
    const was = Object.fromEntries(Object.keys(next).map((key) => [key, all[key as keyof typeof all]])) as Look
    const put = async (look: Look) => { await updateTagMeta(tag.key, look); refresh() }
    await put(next)
    emitWeftUndo({ label: `#${tag.key}`, undo: () => put(was), redo: () => put(next) })
  })

  const rename = (tag: TagWithPreviewDTO, name: string) => run(async () => {
    const res = await renameTag(tag.key, name)
    onGone?.(tag.key, name)
    told(t('tags.renamedToast', { count: res.affected }), res.change_id, `${tag.key} → ${name}`)
  })

  return {
    change,
    save: async (tag: TagWithPreviewDTO, draft: TagDraft) => {
      const look: Look = {}
      if (draft.color !== (tag.color ?? '')) look.color = draft.color
      if (draft.group_id !== (tag.group_id ?? '')) look.group_id = draft.group_id
      if (Object.keys(look).length) await change(tag, look)
      if (draft.name !== tag.key) await rename(tag, draft.name)
    },
    merge: (source: string, target: string) => run(async () => {
      const res = await mergeTags([source], target)
      onGone?.(source, target)
      told(zh ? `已把「${source}」合并到「${target}」` : `Merged “${source}” into “${target}”`, res.change_id, `${source} → ${target}`)
    }),
    remove: (tag: TagWithPreviewDTO) => run(async () => {
      const res = await deleteTag(tag.key)
      onGone?.(tag.key, null)
      told(t('tags.deletedToast', { count: res.affected }), res.change_id, `− ${tag.key}`)
    }),
    createGroup: (name: string, color: string) => run(async () => { await createTagGroup({ name, color }) }),
    deleteGroup: (id: string) => run(async () => { await deleteTagGroup(id) }),
  }
}
