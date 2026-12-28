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
