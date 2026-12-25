import type { TrashFolderDTO } from '../../../api/endpoints/trash'

export const trashUrl = (folderId?: string) => (folderId ? `/trash?in=${encodeURIComponent(folderId)}` : '/trash')

export const itemsSaid = (n: number, zh: boolean) => (zh ? `${n.toLocaleString()} 个素材` : `${n.toLocaleString()} item${n === 1 ? '' : 's'}`)

/** What went along with a folder: "4 个素材、2 个子文件夹". */
export function wentAlong({ asset_count: assets, folder_count: folders }: TrashFolderDTO, zh: boolean): string {
  return [assets > 0 && itemsSaid(assets, zh), folders > 0 && (zh ? `${folders.toLocaleString()} 个子文件夹` : `${folders.toLocaleString()} folder${folders === 1 ? '' : 's'}`)].filter(Boolean).join(zh ? '、' : ', ')
}

