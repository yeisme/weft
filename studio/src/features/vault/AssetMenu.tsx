import { ArrowRightCircle, AtSign, CalendarClock, Copy, Download, ExternalLink, Eye, FolderInput, FolderMinus, FolderOpen, Globe, LayoutDashboard, Star, Tag, TextCursorInput } from 'lucide-react'
import type { AssetDTO, AssetStage, CollectionDTO } from '../../api/types.gen'
import { TrashGlyph } from '../../components/icons/places'
import { ContextMenu, type ContextMenuItem, type ContextMenuState } from '../../components/ui/ContextMenu'
import { useI18n } from '../../i18n'
import { formatCopy } from '../../i18n/formatCopy'
import { useUIStore } from '../../state/ui'
import { getNextAssetStage } from './AssetCardHoverBar'
import { useFolderActions } from './folders/useFolderActions'
import { opensInApp } from './media/opensInApp'
import { Stars } from './place/Stars'
import { useRate } from './place/useChange'
import { quickPick } from './quickPick'
import { useTrash } from './trash/useTrash'
import { useFileActions } from './useFileActions'

interface AssetMenuProps {
  menu: ContextMenuState<AssetDTO>
  onClose: () => void
  /** What is ticked. The menu is about all of it when the asset under the pointer is part of it. */
  picked: readonly AssetDTO[]
  /** The folder on screen, which things can be taken out of. */
  folder?: CollectionDTO
  readOnly: boolean
  onLook: (asset: AssetDTO) => void
  onStage: (asset: AssetDTO, stage: AssetStage) => void
  onCanvas: (asset: AssetDTO) => void
  onWatch: (asset: AssetDTO) => void
}

const icon = (Glyph: typeof Copy) => <Glyph size={15} strokeWidth={1.8} />

/** The menu under the pointer, for one asset or for everything that is ticked. */
export function AssetMenu({ menu, onClose, picked, folder, readOnly, onLook, onStage, onCanvas, onWatch }: AssetMenuProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const file = useFileActions()
  const folders = useFolderActions()
  const trash = useTrash()
  const rate = useRate()
  const under = menu.data
  if (!under) return null

  const assets = picked.some((asset) => asset.id === under.id) ? picked : [under]
  const [asset] = assets
  const ids = assets.map((one) => one.id)
  const many = assets.length > 1
  const rating = assets.every((one) => one.rating === asset.rating) ? asset.rating : 0
  const next = getNextAssetStage(asset.stage)

  const list: (ContextMenuItem | false)[] = [
    !many && { id: 'look', label: zh ? '快速查看' : 'Quick Look', icon: icon(Eye), shortcut: zh ? '空格' : 'Space', onSelect: () => onLook(asset) },
    !many && !readOnly && opensInApp(asset) && { id: 'open-app', label: formatCopy(locale).open, icon: icon(ExternalLink), onSelect: () => file.open(asset) },
    !many && file.canReveal && { id: 'reveal', label: t('inspector.reveal'), icon: icon(FolderOpen), onSelect: () => file.reveal(asset) },
    !many && Boolean(asset.source_url) && { id: 'visit', label: zh ? '打开网页' : 'Open the page', icon: icon(Globe), onSelect: () => file.visit(asset.source_url!) },
    !many && !readOnly && { id: 'line-1', divider: true },
    !readOnly && { id: 'folder', label: zh ? '放进文件夹…' : 'Put in a folder…', icon: icon(FolderInput), shortcut: 'F', onSelect: () => quickPick('folder') },
    !readOnly && { id: 'tag', label: zh ? '加标签…' : 'Add tags…', icon: icon(Tag), shortcut: 'T', onSelect: () => quickPick('tag') },
    !readOnly && { id: 'rate', label: zh ? '评分' : 'Rating', icon: icon(Star), row: (close) => <Stars value={rating} onRate={(stars) => { close(); void rate(ids, stars) }} /> },
    !many && !readOnly && Boolean(next) && { id: 'stage', label: zh ? `标为「${t(`stage.${next!}` as const)}」` : `Mark as ${t(`stage.${next!}` as const)}`, icon: icon(ArrowRightCircle), onSelect: () => onStage(asset, next!) },
    { id: 'line-2', divider: true },
    { id: 'copy', label: many ? (zh ? '拷贝链接' : 'Copy links') : zh ? '拷贝' : 'Copy', icon: icon(Copy), shortcut: '⌘C', onSelect: () => file.copy(assets) },
    !many && file.offersWords(asset) && { id: 'copy-words', label: zh ? '拷贝全文' : 'Copy the text', icon: icon(TextCursorInput), onSelect: () => file.copyWords(asset) },
    { id: 'download', label: formatCopy(locale).download, icon: icon(Download), onSelect: () => file.download(assets) },
    !many && { id: 'line-3', divider: true },
    !many && { id: 'agent', label: zh ? '问 Agent' : 'Ask the Agent', icon: icon(AtSign), onSelect: () => useUIStore.getState().sendAssetToAgent(asset.id) },
    !many && !readOnly && { id: 'canvas', label: zh ? '放到画布上' : 'Put on the canvas', icon: icon(LayoutDashboard), onSelect: () => onCanvas(asset) },
    !many && !readOnly && Boolean(asset.source_url) && { id: 'watch', label: zh ? '定期看看…' : 'Look at it regularly…', icon: icon(CalendarClock), onSelect: () => onWatch(asset) },
    !readOnly && { id: 'line-4', divider: true },
    !readOnly && Boolean(folder) && { id: 'out', label: zh ? `从「${folder!.name}」移出` : `Take out of “${folder!.name}”`, icon: icon(FolderMinus), onSelect: () => void folders.takeOut(ids, folder!) },
    !readOnly && { id: 'trash', label: many ? (zh ? `把 ${ids.length} 个素材移到回收站` : `Move ${ids.length} items to the trash`) : zh ? '移到回收站' : 'Move to the trash', icon: <TrashGlyph size={16} />, shortcut: '⌘⌫', danger: true, onSelect: () => void trash.put({ asset_ids: ids }, many ? undefined : asset.title) },
  ]
  return <ContextMenu open={menu.open} x={menu.x} y={menu.y} onClose={onClose} items={list.filter((item): item is ContextMenuItem => Boolean(item))} ariaLabel={zh ? '素材操作' : 'Asset actions'} testId="asset-context-menu" />
}
