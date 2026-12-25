import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listTrash, trashQueryKeys } from '../../../api/endpoints/trash'
import { TrashGlyph } from '../../../components/icons/places'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { Popover } from '../../../components/ui/Popover'
import { useI18n } from '../../../i18n'
import { fileSize } from '../FileCard'
import { useDestroyQuestion } from './useEmptyTrash'
import { useTrash } from './useTrash'
import { useTrashQuestion } from './useTrashFolders'
import './trash.css'

/** A folder with assets in it was thrown away: do they go along? */
function FolderQuestion() {
  const zh = useI18n().locale === 'zh-CN'
  const asking = useTrashQuestion((s) => s.asking)
  const trash = useTrash()
  const nearRef = useMemo(() => ({ current: asking?.near ?? null }), [asking])
  if (!asking) return null
  const { folders } = asking
  const close = () => useTrashQuestion.setState({ asking: null })
  const go = (withAssets: boolean) => {
    close()
    void trash.put({ folder_ids: folders.map((c) => c.id), with_assets: withAssets || undefined }, !withAssets && folders.length === 1 ? folders[0].name : undefined)
  }
  // A folder that goes along inside another one is counted there. Smart folders hold nothing themselves.
  const count = folders.filter((c) => c.kind !== 'smart' && !folders.some((other) => other.id === c.parent_id)).reduce((sum, c) => sum + (c.deep_count ?? c.item_count), 0)
  return (
    <Popover open anchorRef={nearRef} onClose={close} name="trash-question" label={zh ? '移到回收站' : 'Move to the trash'} align="start" side="top" width={296} testId="trash-folder-question" className="p-4">
      <h3 className="text-[14px] leading-5 font-semibold text-[var(--ink)]">
        {folders.length > 1
          ? zh ? `这 ${folders.length} 个文件夹里有 ${count} 个素材` : `These ${folders.length} folders hold ${count} items`
          : zh ? `「${folders[0].name}」里有 ${count} 个素材` : `“${folders[0].name}” holds ${count} item${count === 1 ? '' : 's'}`}
      </h3>
      <p className="mt-1 text-[13px] leading-5 text-[var(--ink-2)]">{zh ? '同时在别的文件夹里的素材总会留下。两种都能从回收站放回来。' : 'Items that are in another folder too always stay. Both can be put back from the trash.'}</p>
      <div className="mt-3 flex flex-col gap-1.5">
        <Button autoFocus variant="primary" size="sm" onClick={() => go(false)}>{zh ? '只移走文件夹，素材留在库里' : 'Only the folder, keep the items'}</Button>
        <Button variant="secondary" size="sm" onClick={() => go(true)}>{zh ? '连同素材一起移走' : 'The items as well'}</Button>
      </div>
    </Popover>
  )
}

function DestroyQuestion() {
  const zh = useI18n().locale === 'zh-CN'
  const asking = useDestroyQuestion((s) => s.asking)
  const trash = useTrash()
  const { data } = useQuery({ queryKey: [...trashQueryKeys.all, 'newest'], queryFn: ({ signal }) => listTrash({ limit: 1 }, signal), enabled: Boolean(asking), staleTime: 0 })
  if (!asking) return null
  const close = () => useDestroyQuestion.setState({ asking: null })
  const all = 'all' in asking
  const count = all ? data?.entry_count ?? 0 : asking.assetIds.length + asking.folderIds.length
  // Whatever lands in the trash after this moment was not seen by the person who presses the button.
  const before = [...(data?.items ?? []), ...(data?.folders ?? [])].map((entry) => entry.deleted_at).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1)
  const go = () => {
    close()
    void trash.destroy(all ? { all: true, before } : { asset_ids: asking.assetIds, folder_ids: asking.folderIds })
  }
  return (
    <Modal open onClose={close} title={all ? (zh ? '清空回收站？' : 'Empty the trash?') : zh ? '永久删除？' : 'Delete for good?'} widthClass="max-w-[400px]">
      <div className="flex gap-4" data-testid="trash-destroy-question">
        <TrashGlyph size={44} state="full" className="mt-0.5 text-[var(--ink-3)]" />
        <div className="min-w-0 text-[14px] leading-[22px] text-[var(--ink-2)]">
          <p>
            {all
              ? zh ? `${count.toLocaleString()} 项会永久删除${data?.frees_bytes ? `，腾出 ${fileSize(data.frees_bytes)}` : ''}。` : `${count.toLocaleString()} item${count === 1 ? '' : 's'} will be deleted for good${data?.frees_bytes ? `, freeing ${fileSize(data.frees_bytes)}` : ''}.`
              : asking.name ? (zh ? `「${asking.name}」会永久删除。` : `“${asking.name}” will be deleted for good.`) : zh ? `选中的 ${count} 项会永久删除。` : `The ${count} selected items will be deleted for good.`}
          </p>
          <p className="mt-1 text-[var(--ink-3)]">{zh ? '这一步不能撤销。' : 'This cannot be undone.'}</p>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" size="sm" autoFocus onClick={close}>{zh ? '取消' : 'Cancel'}</Button>
        <Button variant="danger" size="sm" data-testid="trash-destroy-confirm" disabled={count === 0 || (all && !before)} onClick={go}>{all ? (zh ? '清空' : 'Empty') : zh ? '永久删除' : 'Delete'}</Button>
      </div>
    </Modal>
  )
}

export function TrashQuestions() {
  return <><FolderQuestion /><DestroyQuestion /></>
}
