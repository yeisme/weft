import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import type { ListTrashResponse, TrashAssetDTO, TrashFolderDTO } from '../../../api/endpoints/trash'
import { FolderGlyph, TrashGlyph } from '../../../components/icons/places'
import { Button } from '../../../components/ui/Button'
import { useI18n } from '../../../i18n'
import { ago, stamp } from '../../../i18n/ago'
import { fileSize } from '../FileCover'
import { FolderPocket } from '../folders/FolderPocket'
import { ObjectStand } from '../objects/InspectorParts'
import { kindName } from '../objects/objectFacts'
import { Facts } from '../place/Facts'
import { itemsSaid, wentAlong } from './trashWords'

interface TrashPanelProps {
  items: TrashAssetDTO[]
  folders: TrashFolderDTO[]
  about?: ListTrashResponse
  readOnly: boolean
  onPutBack: () => void
  onDestroy: () => void
  onLook: (id: string) => void
}

/** The right side of the trash: what a thing is, where it was, when it went, and the two ways out. */
export function TrashPanel({ items, folders, about, readOnly, onPutBack, onDestroy, onLook }: TrashPanelProps) {
  const zh = useI18n().locale === 'zh-CN'
  const count = items.length + folders.length
  const days = about?.auto_clear_days ?? 0
  const left = (n: number | undefined) => (n === undefined ? '' : n <= 0 ? (zh ? '今天' : 'today') : zh ? `还有 ${n} 天` : `in ${n} day${n === 1 ? '' : 's'}`)
  const ways: ReactNode = !readOnly && (
    <div className="mt-4 flex gap-2">
      <Button size="sm" variant="primary" className="flex-1" data-testid="trash-put-back" onClick={onPutBack}><RotateCcw className="h-3.5 w-3.5" />{zh ? '放回原处' : 'Put back'}</Button>
      <Button size="sm" variant="secondary" data-testid="trash-destroy" onClick={onDestroy}>{zh ? '永久删除' : 'Delete'}</Button>
    </div>
  )

  if (!count) {
    return (
      <div className="weft-panel" data-testid="trash-panel">
        <div className="flex items-center gap-3"><TrashGlyph size={40} state={about?.entry_count ? 'full' : 'empty'} className="text-[var(--ink-2)]" /><h2 className="weft-panel-name">{zh ? '回收站' : 'Trash'}</h2></div>
        <Facts rows={[
          [zh ? '素材' : 'Assets', about?.asset_count ? about.asset_count.toLocaleString() : ''],
          [zh ? '文件夹' : 'Folders', about?.folder_count ? about.folder_count.toLocaleString() : ''],
          [zh ? '清空可腾出' : 'Emptying frees', about?.frees_bytes ? fileSize(about.frees_bytes) : ''],
          [zh ? '自动清除' : 'Cleared by itself', days ? (zh ? `${days} 天后` : `after ${days} days`) : zh ? '从不' : 'never'],
        ]} />
        {Boolean(about?.entry_count) && !readOnly && <p className="mt-3 text-[13px] leading-5 text-[var(--ink-3)]">{zh ? '拖到左侧的文件夹上，可以直接放回到那里。' : 'Drag something onto a folder on the left to put it back right there.'}</p>}
      </div>
    )
  }

  if (count > 1) {
    const size = items.reduce((sum, item) => sum + (item.asset.blob?.size ?? 0), 0)
    return (
      <div className="weft-panel" data-testid="trash-panel">
        <h2 className="weft-panel-name">{zh ? `已选 ${count} 项` : `${count} selected`}</h2>
        <Facts rows={[[zh ? '素材' : 'Assets', items.length ? String(items.length) : ''], [zh ? '文件夹' : 'Folders', folders.length ? String(folders.length) : ''], [zh ? '大小' : 'Size', size ? fileSize(size) : '']]} />
        {ways}
      </div>
    )
  }

  if (folders.length) {
    const [folder] = folders
    return (
      <div className="weft-panel" data-testid="trash-panel">
        <div className="mx-auto mb-3 w-[180px]"><FolderPocket name="" label={folder.name} pictures={folder.preview_urls} color={folder.color} smart={folder.kind === 'smart'} onOpen={() => {}} /></div>
        <h2 className="weft-panel-name">{folder.name}</h2>
        {folder.note && <p className="mt-1 text-[13px] leading-5 text-[var(--ink-2)]">{folder.note}</p>}
        {ways}
        <Facts rows={[
          [zh ? '原来在' : 'Was in', folder.parent_path || (zh ? '最外层' : 'the top level')],
          [zh ? '一起移走' : 'Went along', wentAlong(folder, zh) || (zh ? '没有' : 'nothing')],
          [zh ? '留在库里' : 'Stayed', folder.item_count ? itemsSaid(folder.item_count, zh) : ''],
          [zh ? '移走时间' : 'Thrown away', stamp(folder.deleted_at)],
          [zh ? '自动清除' : 'Cleared', left(folder.retention_days_left)],
        ]} />
      </div>
    )
  }

  const [item] = items
  const blob = item.asset.blob
  return (
    <div className="weft-panel" data-testid="trash-panel">
      <ObjectStand asset={item.asset} onOpen={() => onLook(item.id)} />
      <h2 className="weft-panel-name">{item.title || item.id}</h2>
      <p className="mt-0.5 text-[13px] leading-5 text-[var(--ink-3)]">{[kindName(item.asset, zh), blob?.width && blob.height ? `${blob.width} × ${blob.height}` : '', blob ? fileSize(blob.size) : ''].filter(Boolean).join(' · ')}</p>
      {ways}
      <section className="weft-panel-part mt-4">
        <h3>{zh ? '放回到' : 'Goes back to'}</h3>
        <div className="flex flex-wrap gap-1.5">
          {item.from.map((place) => <span key={place.id} className="weft-chip" data-size="sm" data-off={!place.live || undefined} title={place.live ? undefined : zh ? '这个文件夹也在回收站里' : 'This folder is in the trash too'}><FolderGlyph size={15} /><span className="truncate">{place.path}</span></span>)}
          {!item.from.some((place) => place.live) && <span className="text-[13px] leading-6 text-[var(--ink-2)]">{zh ? '素材库（不在任何文件夹里）' : 'The library, in no folder'}</span>}
        </div>
      </section>
      <Facts rows={[
        [zh ? '移走时间' : 'Thrown away', `${stamp(item.deleted_at)} · ${ago(item.deleted_at, zh)}`],
        [zh ? '自动清除' : 'Cleared', left(item.retention_days_left)],
        [zh ? '收入时间' : 'Added', stamp(item.asset.created_at)],
        [zh ? '来源' : 'Source', item.asset.source_label || item.asset.source_url || ''],
      ]} />
    </div>
  )
}
