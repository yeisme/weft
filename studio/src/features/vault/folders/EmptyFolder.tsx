import { Upload } from 'lucide-react'
import type { CollectionDTO } from '../../../api/types.gen'
import { Button } from '../../../components/ui/Button'
import { useI18n } from '../../../i18n'
import { FolderPocket } from './FolderPocket'

/** A folder without assets of its own. With folders inside it only says a word below them. */
export function EmptyFolder({ folder, hasFolders, readOnly, onImport }: { folder: CollectionDTO; hasFolders: boolean; readOnly: boolean; onImport: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <div data-testid="folder-empty-state" className={`flex flex-col items-center gap-1 px-6 text-center ${hasFolders ? 'py-10' : 'flex-1 justify-center pb-40'}`}>
      {!hasFolders && <div className="mb-3 w-[132px]" aria-hidden="true"><FolderPocket name="" label="" pictures={[]} color={folder.color} onOpen={() => {}} /></div>}
      <h2 className="text-[17px] leading-6 font-semibold text-[var(--ink)]">{hasFolders ? (zh ? '素材都在子文件夹里' : 'The items are in the folders inside') : zh ? '这个文件夹还是空的' : 'This folder is still empty'}</h2>
      <p className="max-w-[340px] text-[14px] leading-[22px] text-[var(--ink-2)]">{zh ? '把素材拖到左侧的文件夹上，或者把文件直接拖进来。' : 'Drag items onto the folder on the left, or drop files right here.'}</p>
      {!readOnly && <Button size="sm" variant="secondary" className="mt-3" onClick={onImport}><Upload className="h-3.5 w-3.5" />{zh ? '导入文件' : 'Import files'}</Button>}
    </div>
  )
}

/** The address names a folder that is not there any more. It may well lie in the trash. */
export function GoneFolder({ onBack }: { onBack: () => void }) {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <div data-testid="folder-not-found" className="flex flex-1 flex-col items-center justify-center gap-1 px-6 pb-40 text-center">
      <h2 className="text-[17px] leading-6 font-semibold text-[var(--ink)]">{zh ? '找不到这个文件夹' : 'This folder is not there'}</h2>
      <p className="max-w-[340px] text-[14px] leading-[22px] text-[var(--ink-2)]">{zh ? '它可能被移到了回收站，从那里可以放回来。' : 'It may be in the trash. You can put it back from there.'}</p>
      <Button size="sm" variant="secondary" className="mt-3" onClick={onBack}>{zh ? '回到全部资产' : 'Back to the library'}</Button>
    </div>
  )
}

export function NothingLoose() {
  const zh = useI18n().locale === 'zh-CN'
  return (
    <div data-testid="unsorted-empty" className="flex flex-1 flex-col items-center justify-center gap-1 px-6 pb-40 text-center">
      <h2 className="text-[17px] leading-6 font-semibold text-[var(--ink)]">{zh ? '都整理好了' : 'Everything is sorted'}</h2>
      <p className="max-w-[340px] text-[14px] leading-[22px] text-[var(--ink-2)]">{zh ? '新收进来、还没放进文件夹的素材会出现在这里。' : 'New things that lie in no folder yet show up here.'}</p>
    </div>
  )
}
