import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Bilingual copy for M18 Wave 1 Lane 1 (Shell, chrome, mobile PWA & 5-theme switcher).
 * `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // Top bar & Display popover (#02)
  displayButton: 'Display',
  displayTitle: 'Display',
  displayViewLabel: 'View',
  displayDensityLabel: 'Density',
  densityCompact: 'Compact',
  densityStandard: 'Standard',
  densityGallery: 'Gallery',
  queryTimingMs: 'Query took {ms} ms',
  readOnlyPill: 'Read-only',
  undoAction: 'Undo',
  redoAction: 'Redo',
  historyAction: 'History',
  captureAction: 'Capture',
  filterAction: 'Filters',
  zoomLabel: 'Tile size',
  agentButtonLabel: 'Agent',

  // Left rail & Pinned spaces (#03)
  pinnedSpacesLabel: 'Pinned spaces',
  showAllItems: 'Show all {count} items',
  railMore: 'More',
  settings: 'Appearance and language',
  language: 'Language',
  showFewerItems: 'Show fewer',
  expandSection: 'Expand {section}',
  collapseSection: 'Collapse {section}',

  // Vault overview (#04)
  overviewTitle: 'Current view',
  overviewCount: '{count} items',
  overviewUnavailable: 'Unavailable',
  overviewError: 'Vault overview data is unavailable right now.',
  overviewRetry: 'Retry overview',
  overviewSpectrum: 'Colour spectrum',
  overviewHueHint: 'Hue {deg}°, about {count} items',
  overviewTypes: 'Media mix',
  overviewTopTags: 'Top tags',
  overviewDropHint: 'Drop files here to import',
  overviewDropShortcut: '⌘N to capture',
  overviewKindImage: 'Images',
  overviewKindDoc: 'Docs',
  overviewKindAudio: 'Audio',
  overviewKindVideo: 'Video',
  overviewKindOther: 'Other',

  // Command palette (#05)
  paletteTracksGroup: 'Tracks',
  palettePreviewEmpty: 'Select an item to preview',
  paletteHintOpen: 'Open',
  paletteHintPrimary: 'Play / primary',
  paletteHintCopyRef: 'Copy ref',
  paletteHintNavigate: 'Select',
  paletteCopiedRef: 'Copied {value}',
  paletteLinesCount: '{count} lines',

  // Edge handles (#07)
  leftEdgeTooltip: 'Sidebar',
  rightEdgeTooltip: 'Inspector',

  // Toast deck (#08)
  toastDismiss: 'Dismiss notification',
  toastRegionLabel: 'Notifications',

  // Theme switcher (#47)
  themeMenuLabel: 'Appearance theme',
  themeLight: 'Warm Paper',
  themeDark: 'Obsidian Dark',
  themeSage: 'Sage Paper',
  themeSand: 'Warm Sand',
  themeMidnight: 'Midnight Slate',
} as const

export type M18ShellKey = keyof typeof en

const zhCN: Record<M18ShellKey, string> = {
  // Top bar & Display popover (#02)
  displayButton: '显示',
  displayTitle: '显示',
  displayViewLabel: '视图',
  displayDensityLabel: '密度',
  densityCompact: '紧凑',
  densityStandard: '标准',
  densityGallery: '画廊',
  queryTimingMs: '本次查询 {ms} ms',
  readOnlyPill: '只读',
  undoAction: '撤销',
  redoAction: '重做',
  historyAction: '历史记录',
  captureAction: '采集',
  filterAction: '筛选',
  zoomLabel: '卡片尺寸',
  agentButtonLabel: 'Agent',

  // Left rail & Pinned spaces (#03)
  pinnedSpacesLabel: '常用空间',
  showAllItems: '显示全部 {count} 项',
  railMore: '更多',
  settings: '外观与语言',
  language: '语言',
  showFewerItems: '收起部分',
  expandSection: '展开{section}',
  collapseSection: '收起{section}',

  // Vault overview (#04)
  overviewTitle: '当前视图',
  overviewCount: '{count} 项',
  overviewUnavailable: '暂不可用',
  overviewError: '资产库概览数据暂时不可用。',
  overviewRetry: '重试概览',
  overviewSpectrum: '色谱',
  overviewHueHint: '色相 {deg}°，约 {count} 项',
  overviewTypes: '内容分布',
  overviewTopTags: '热门标签',
  overviewDropHint: '把文件拖到这里导入',
  overviewDropShortcut: '⌘N 快速采集',
  overviewKindImage: '图片',
  overviewKindDoc: '文档',
  overviewKindAudio: '音频',
  overviewKindVideo: '视频',
  overviewKindOther: '其他',

  // Command palette (#05)
  paletteTracksGroup: '曲目',
  palettePreviewEmpty: '选择一项以预览',
  paletteHintOpen: '打开',
  paletteHintPrimary: '播放 / 主要动作',
  paletteHintCopyRef: '复制引用',
  paletteHintNavigate: '选择',
  paletteCopiedRef: '已复制 {value}',
  paletteLinesCount: '共 {count} 行',

  // Edge handles (#07)
  leftEdgeTooltip: '左侧栏',
  rightEdgeTooltip: '检视栏',

  // Toast deck (#08)
  toastDismiss: '关闭通知',
  toastRegionLabel: '通知列表',

  // Theme switcher (#47)
  themeMenuLabel: '外观主题',
  themeLight: '瑞士暖纸',
  themeDark: '黑曜暗房',
  themeSage: '鼠尾草纸',
  themeSand: '暖砂档案',
  themeMidnight: '午夜石青',
}

export const m18ShellCopy = { 'zh-CN': zhCN, en } as const

export type M18ShellParams = Record<string, string | number>
export type M18ShellT = (key: M18ShellKey, params?: M18ShellParams) => string

export function translateShell(
  locale: StudioLocale,
  key: M18ShellKey,
  params?: M18ShellParams,
): string {
  const raw: string = m18ShellCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useShellT(): M18ShellT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<M18ShellT>(
    () => (key, params) => translateShell(locale, key, params),
    [locale],
  )
}
