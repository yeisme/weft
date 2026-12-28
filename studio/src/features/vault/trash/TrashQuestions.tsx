import { useEffect, useMemo, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { listTrash, trashQueryKeys } from '../../../api/endpoints/trash'
import { listCollections } from '../../../api/endpoints/vault'
import { buildLibraryUrl } from '../../../app/router'
import { TrashGlyph } from '../../../components/icons/places'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { Popover } from '../../../components/ui/Popover'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { fileSize } from '../FileCover'
import { useDestroyQuestion } from './useEmptyTrash'
import { useTrash } from './useTrash'
import { keepPlace, useTrashQuestion } from './useTrashFolders'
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
  const go = async (withAssets: boolean) => {
    const back = keepPlace(asking.near)
    close()
    if (await trash.put({ folder_ids: folders.map((c) => c.id), with_assets: withAssets || undefined }, folders.length === 1 ? folders[0].name : undefined)) back()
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
        <Button autoFocus variant="primary" size="sm" onClick={() => void go(false)}>{zh ? '只移走文件夹，素材留在库里' : 'Only the folder, keep the items'}</Button>
        <Button variant="secondary" size="sm" onClick={() => void go(true)}>{zh ? '连同素材一起移走' : 'The items as well'}</Button>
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
  const title = all
    ? zh ? '清空回收站？' : 'Empty the trash?'
    : asking.name ? (zh ? `永久删除「${asking.name}」？` : `Delete “${asking.name}” for good?`) : zh ? `永久删除这 ${count} 项？` : `Delete these ${count} items for good?`
  const frees = all && data?.frees_bytes ? fileSize(data.frees_bytes) : ''
  return (
    <Modal open question onClose={close} title={title} widthClass="max-w-[300px]">
      <div className="flex flex-col items-center text-center" data-testid="trash-destroy-question">
        <TrashGlyph size={52} state="full" className="text-[var(--ink-2)]" style={{ '--ground': 'var(--bg-elevated)' } as React.CSSProperties} />
        <p className="mt-3 text-[15px] leading-[22px] font-semibold text-balance text-[var(--ink)]" aria-hidden="true">{title}</p>
        <p className="mt-1 text-[13px] leading-5 text-pretty text-[var(--ink-2)]">
          {all && <>{zh ? `${count.toLocaleString()} 项会永久删除${frees ? `，腾出 ${frees}` : ''}。` : `${count.toLocaleString()} item${count === 1 ? '' : 's'} will be deleted for good${frees ? `, freeing ${frees}` : ''}.`}<br /></>}
          {zh ? '这一步不能撤销。' : 'This cannot be undone.'}
        </p>
        <div className="mt-4 grid w-full grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" autoFocus onClick={close}>{zh ? '取消' : 'Cancel'}</Button>
          <Button variant="danger" size="sm" data-testid="trash-destroy-confirm" disabled={count === 0 || (all && !before)} onClick={go}>{all ? (zh ? '清空' : 'Empty') : zh ? '永久删除' : 'Delete'}</Button>
        </div>
      </div>
    </Modal>
  )
}

/** The folder on screen was thrown away, here or by somebody else. The one above it is shown instead. */
function LeaveLostFolder() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const id = pathname === '/library' || pathname === '/' ? new URLSearchParams(search).get('folder') ?? undefined : undefined
  const { data } = useQuery({ queryKey: queryKeys.vaultCollectionsAll, queryFn: ({ signal }) => listCollections(undefined, signal), staleTime: 20_000, enabled: Boolean(id) })
  const seen = useRef<{ id: string; above: string } | null>(null)
  useEffect(() => {
    if (!id || !data) return
    const here = data.items.find((c) => c.id === id)
    if (here) { seen.current = { id, above: here.parent_id ?? '' }; return }
    if (seen.current?.id !== id) return
    const { above } = seen.current
    seen.current = null
    navigate(buildLibraryUrl({ folder: data.items.some((c) => c.id === above) ? above : undefined }), { replace: true })
  }, [data, id, navigate])
  return null
}

export function TrashQuestions() {
  return <><FolderQuestion /><DestroyQuestion /><LeaveLostFolder /></>
}
