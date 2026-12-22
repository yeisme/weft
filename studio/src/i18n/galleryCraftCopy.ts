import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Bilingual copy for Studio Wave 1A:
 * Select & Pack marquee selection, Interactive Fanning Folders,
 * and Progressive Blur & Melting Chrome.
 * `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // Select & Pack marquee
  'marquee.countOne': '1 item',
  'marquee.countMany': '{count} items',
  'marquee.modeAdd': 'Add',
  'marquee.modeSubtract': 'Remove',
  'marquee.regionAria': 'Gallery selection marquee',
  'marquee.liveSelected': '{count} items selected',

  // Batch Dock Pack .zip & @Agent
  'pack.btn': 'Pack .zip',
  'pack.packing': 'Packing {done}/{total}',
  'pack.done': 'Packed {count} items into .zip',
  'pack.partial': 'Packed {bundled} of {total} files ({failed} metadata only)',
  'pack.emptyBinaries': 'Could not download any selected files',
  'pack.failed': 'Could not pack .zip archive',
  'pack.manifestNote': 'Packed from Weft Studio selection',
  'pack.agentBtn': '@Agent',
  'pack.agentAria': 'Send {count} selected items to Agent',
  'pack.agentToast': 'Sent {count} items to Agent',

  // Interactive Fanning Folders
  'folder.emptySheet': 'Empty folder',
  'folder.dropHint': 'Drop to file in {name}',
  'folder.openAria': 'Open folder {name}',
  'folder.previewAlt': 'Folder preview',
  'folder.dirsShort': '{count} sub',

  // Melting Sidebar Chrome
  'chrome.expandSidebar': 'Expand sidebar',
  'chrome.collapseSidebar': 'Collapse sidebar',

  // Tactile Paper Stack (Wave 4A)
  'paperDrag.draggingOne': 'Dragging 1 item',
  'paperDrag.draggingMany': 'Dragging {count} items',
  'paperDrag.dropReady': 'Release to attach',

  // Unfiled Inbox Triage Deck (Wave 4A)
  'triage.trigger': 'Triage unfiled',
  'triage.triggerAria': 'Triage {count} unfiled spark items',
  'triage.title': 'Inbox triage',
  'triage.subtitle': '{remaining} unfiled remaining',
  'triage.close': 'Close triage',
  'triage.curate': 'Curate',
  'triage.folder': 'Folder',
  'triage.tag': 'Tag',
  'triage.skip': 'Skip',
  'triage.trash': 'Trash',
  'triage.undo': 'Undo',
  'triage.rateAria': 'Rate {rating} of 5',
  'triage.folderPlaceholder': 'Search folder to file into...',
  'triage.folderEmpty': 'No matching folders',
  'triage.tagPlaceholder': 'Add tag and press Enter...',
  'triage.tagApply': 'Add',
  'triage.tagAdded': 'Added #{tag}',
  'triage.curatedToast': 'Marked as curated',
  'triage.filedToast': 'Filed in {name}',
  'triage.trashedToast': 'Moved to trash (⌘Z to undo)',
  'triage.undoneToast': 'Restored previous item',
  'triage.progress': '{done} of {total}',
  'triage.zeroTitle': 'Inbox zero',
  'triage.zeroDesc': 'Every unfiled spark in this batch has been sorted.',
  'triage.zeroSummary': '{curated} curated · {filed} filed · {skipped} skipped · {trashed} trashed',
  'triage.doneBtn': 'Done',
  'triage.kbdHint': 'Space/→ Curate · 1–5 Rate · F Folder · T Tag · S Skip · ⌫ Trash · ⌘Z Undo',
} as const

export type GalleryCraftKey = keyof typeof en

const zhCN: Record<GalleryCraftKey, string> = {
  // 框选打包
  'marquee.countOne': '1 项',
  'marquee.countMany': '{count} 项',
  'marquee.modeAdd': '追加',
  'marquee.modeSubtract': '减选',
  'marquee.regionAria': '画廊框选区域',
  'marquee.liveSelected': '已选中 {count} 项',

  // 批量操作栏打包与 @Agent
  'pack.btn': '打包 .zip',
  'pack.packing': '打包中 {done}/{total}',
  'pack.done': '已将 {count} 项打包为 .zip',
  'pack.partial': '已打包 {bundled}/{total} 个原件（{failed} 项仅含元数据）',
  'pack.emptyBinaries': '未能下载所选素材原件',
  'pack.failed': '打包 .zip 失败',
  'pack.manifestNote': '由 Weft Studio 框选打包导出',
  'pack.agentBtn': '@Agent',
  'pack.agentAria': '将选中的 {count} 项发送给 Agent',
  'pack.agentToast': '已将 {count} 项附加到 Agent',

  // 扇形展开文件夹
  'folder.emptySheet': '空文件夹',
  'folder.dropHint': '松手归档至 {name}',
  'folder.openAria': '打开文件夹 {name}',
  'folder.previewAlt': '文件夹预览',
  'folder.dirsShort': '{count} 子目录',

  // 融合侧栏开关
  'chrome.expandSidebar': '展开左侧栏',
  'chrome.collapseSidebar': '收起左侧栏',

  // 纸张物理拖拽叠卡（Wave 4A）
  'paperDrag.draggingOne': '正在拖拽 1 项素材',
  'paperDrag.draggingMany': '正在拖拽 {count} 项素材',
  'paperDrag.dropReady': '松手放入',

  // 未归类极速分拣台（Wave 4A）
  'triage.trigger': '整理未归类',
  'triage.triggerAria': '整理 {count} 项未归类灵感',
  'triage.title': '未归类分拣台',
  'triage.subtitle': '剩余 {remaining} 项待整理',
  'triage.close': '关闭分拣台',
  'triage.curate': '标记精选',
  'triage.folder': '归入文件夹',
  'triage.tag': '打标',
  'triage.skip': '跳过',
  'triage.trash': '移入回收站',
  'triage.undo': '撤回',
  'triage.rateAria': '评为 {rating} 星（满分 5 星）',
  'triage.folderPlaceholder': '搜索目标文件夹…',
  'triage.folderEmpty': '没有匹配的文件夹',
  'triage.tagPlaceholder': '输入标签后回车…',
  'triage.tagApply': '添加',
  'triage.tagAdded': '已添加 #{tag}',
  'triage.curatedToast': '已标为精选',
  'triage.filedToast': '已归入 {name}',
  'triage.trashedToast': '已移入回收站（按 ⌘Z 撤回）',
  'triage.undoneToast': '已恢复上一张素材',
  'triage.progress': '已整理 {done} / {total}',
  'triage.zeroTitle': '已全部清空',
  'triage.zeroDesc': '本轮未归类灵感已全部分拣完成。',
  'triage.zeroSummary': '精选 {curated} · 归档 {filed} · 跳过 {skipped} · 回收 {trashed}',
  'triage.doneBtn': '完成',
  'triage.kbdHint': 'Space/→ 精选 · 1–5 评分 · F 归文件夹 · T 标签 · S 跳过 · ⌫ 删除 · ⌘Z 撤回',
}

export const galleryCraftCopy = { 'zh-CN': zhCN, en } as const

export type GalleryCraftParams = Record<string, string | number>

export function translateGalleryCraft(
  locale: StudioLocale,
  key: GalleryCraftKey,
  params?: GalleryCraftParams,
): string {
  const raw: string = galleryCraftCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useGalleryCraftT() {
  const locale = useI18nStore((state) => state.locale)
  return useMemo(
    () => (key: GalleryCraftKey, params?: GalleryCraftParams) =>
      translateGalleryCraft(locale, key, params),
    [locale],
  )
}
