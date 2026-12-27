// M20 Lane 2 · copy for Vault, Asset Inspector, Search & Export upgrades.
// English is the source of truth; zh-CN is typed `Record<M20VaultKey, string>`
// so missing translations fail `tsc`.
import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

const en = {
  // #16 Fuse.js Fuzzy Search
  'search.fuzzyBadge': 'Fuzzy match',
  'search.fuzzyHint': 'Typo-tolerant fuzzy ranking active',

  // #17 JSZip Batch Export
  'zip.exportBtn': 'Download ZIP',
  'zip.exporting': 'Packing {done}/{total}…',
  'zip.exportDone': 'Exported {count} assets to ZIP',
  'zip.exportFailed': 'Couldn’t build ZIP archive',
  'zip.manifestNote': 'Exported from Weft Vault',

  // #18 Share QR Modal
  'qr.trigger': 'QR code',
  'qr.title': 'Open on another device',
  'qr.subtitle': 'Hold a phone at it, on the same network.',
  'qr.onlyHere': 'Only this computer can open this address, so a phone would not get anywhere with it. To see it on another device, pair that device first.',
  'qr.devices': 'Devices & sync',
  'qr.copyLink': 'Copy address',
  'qr.copiedLink': 'Address copied',
  'qr.downloadSvg': 'Download',
  'qr.qrAlt': 'QR code for {title}',
  'qr.error': 'The code could not be made',

  // #19 Gallery Density & Frameless Caption Toggle
  'density.label': 'Grid density',
  'density.compact': 'Compact',
  'density.comfortable': 'Comfortable',
  'density.spacious': 'Spacious',
  'density.captionsShow': 'Show titles',
  'density.captionsHide': 'Frameless',
  'density.captionsAria': 'Toggle card captions',

  // #20 Visual Color Filter Strip Enhancement
  'color.swatchMatchTooltip': '{hex} · {count} matching assets in vault',
  'color.paperSwatches': 'Paper swatches',
  'color.clearFilter': 'Clear color filter',

  // #21 Media Spec & Copyable SHA-256 Inspector Card
  'spec.title': 'Media Spec',
  'spec.dimensions': 'Dimensions',
  'spec.size': 'File size',
  'spec.mime': 'MIME type',
  'spec.created': 'Created',
  'spec.sha256': 'SHA-256',
  'spec.copyHash': 'Copy SHA-256',
  'spec.hashCopied': 'SHA-256 copied',

  // #22 Quick Image Adjust & Filter Studio
  'adjust.trigger': 'Adjust picture',
  'adjust.title': 'Adjust picture',
  'adjust.rotateLeft': 'Turn left',
  'adjust.rotateRight': 'Turn right',
  'adjust.flipH': 'Mirror',
  'adjust.reset': 'Start over',
  'adjust.tone': 'Tone',
  'adjust.copyTitle': '{title}, adjusted',
  'adjust.presetOriginal': 'Original',
  'adjust.presetPaper': 'Warm',
  'adjust.presetBw': 'Black and white',
  'adjust.presetContrast': 'Strong',
  'adjust.downloadPng': 'Download',
  'adjust.saveCopy': 'Save as a new asset',
  'adjust.savedCopy': 'Saved as a new asset. The first one is as it was.',
  'adjust.loadError': 'This picture cannot be opened for changes',

  // #23 Similar Assets Side-by-Side Diff View
  'similar.compareToggle': 'Compare',
  'similar.compareTitle': 'Side-by-side comparison',
  'similar.sizeDelta': 'Size delta',
  'similar.dimLabel': 'Dimensions',
  'similar.sharedTags': 'Shared tags',
  'similar.missingTags': 'Tags to sync',
  'similar.syncTags': 'Sync tags to this asset',
  'similar.syncedTags': 'Synced {count} tags',
  'similar.noTagDiff': 'Tags are already in sync',

  // #24 Visual Smart Folder Rule Builder

  // #25 Search History & Save as Smart Folder
  'searchExt.removeRecent': 'Remove "{term}" from history',
  'searchExt.saveSmartInline': 'Save as Smart Folder',

  // #26 Fast Vault Keyboard Flow Hint Pill
  'kbd.toggleHint': 'Keyboard shortcuts',
  'kbd.moveFocus': 'Move focus',
  'kbd.preview': 'Quick Look',
  'kbd.rate': 'Rate 1–5',
  'kbd.toggleSelect': 'Select',
  'kbd.focusSearch': 'Search',

  // #27 Enhanced Quick Capture

  // #28 Pinned / Favorites Quick Reorder Helper
  'pinned.title': 'Pinned spaces & quick jumps',
  'pinned.moveUp': 'Move up',
  'pinned.moveDown': 'Move down',
  'pinned.unpin': 'Unpin',
  'pinned.restore': 'Restore defaults',
  'pinned.empty': 'All quick spaces unpinned.',
  'pinned.libraryAll': 'All assets',
  'pinned.curated': 'Curated stage',
  'pinned.topRated': 'Top rated (4★+)',
  'pinned.search': 'Global search',

  // #29 Filtered Vault Type/Size Breakdown Bar
  'stats.toggle': 'Vault breakdown',
  'stats.totalSize': '{mb} MB total',
  'stats.images': '{count} images',
  'stats.audio': '{count} audio',
  'stats.video': '{count} video',
  'stats.interactive': '{count} interactive',
  'stats.docs': '{count} docs',
  'stats.items': '{count} loaded',
} as const

export type M20VaultKey = keyof typeof en

const zhCN: Record<M20VaultKey, string> = {
  // #16 Fuse.js Fuzzy Search
  'search.fuzzyBadge': '模糊匹配',
  'search.fuzzyHint': '已启用容错模糊排序',

  // #17 JSZip Batch Export
  'zip.exportBtn': '打包下载 ZIP',
  'zip.exporting': '正在打包 {done}/{total}…',
  'zip.exportDone': '已导出 {count} 个素材为 ZIP',
  'zip.exportFailed': '无法生成 ZIP 压缩包',
  'zip.manifestNote': '导出自 Weft 资料库',

  // #18 Share QR Modal
  'qr.trigger': '二维码',
  'qr.title': '在另一台设备上打开',
  'qr.subtitle': '在同一个网络里，用手机扫一下。',
  'qr.onlyHere': '这个地址只有这台电脑能打开，手机扫了也到不了。想在另一台设备上看，先和它配对。',
  'qr.devices': '设备与同步',
  'qr.copyLink': '复制地址',
  'qr.copiedLink': '地址复制好了',
  'qr.downloadSvg': '下载',
  'qr.qrAlt': '{title} 的二维码',
  'qr.error': '二维码没能生成',

  // #19 Gallery Density & Frameless Caption Toggle
  'density.label': '网格密度',
  'density.compact': '紧凑',
  'density.comfortable': '标准',
  'density.spacious': '舒展',
  'density.captionsShow': '显示标题',
  'density.captionsHide': '纯图无框',
  'density.captionsAria': '切换卡片标题显示',

  // #20 Visual Color Filter Strip Enhancement
  'color.swatchMatchTooltip': '{hex} · 资料库中约 {count} 个匹配项',
  'color.paperSwatches': '纸感色板',
  'color.clearFilter': '清除颜色筛选',

  // #21 Media Spec & Copyable SHA-256 Inspector Card
  'spec.title': '媒体规格',
  'spec.dimensions': '尺寸',
  'spec.size': '文件大小',
  'spec.mime': 'MIME 类型',
  'spec.created': '创建时间',
  'spec.sha256': 'SHA-256 摘要',
  'spec.copyHash': '复制 SHA-256',
  'spec.hashCopied': '已复制 SHA-256',

  // #22 Quick Image Adjust & Filter Studio
  'adjust.trigger': '调整图片',
  'adjust.title': '调整图片',
  'adjust.rotateLeft': '向左转',
  'adjust.rotateRight': '向右转',
  'adjust.flipH': '左右翻转',
  'adjust.reset': '重来',
  'adjust.tone': '色调',
  'adjust.copyTitle': '{title}（调整过）',
  'adjust.presetOriginal': '原图',
  'adjust.presetPaper': '暖纸',
  'adjust.presetBw': '黑白',
  'adjust.presetContrast': '强对比',
  'adjust.downloadPng': '下载',
  'adjust.saveCopy': '存成新素材',
  'adjust.savedCopy': '存成了新素材，原来那张没动',
  'adjust.loadError': '这张图片打不开，没法调整',

  // #23 Similar Assets Side-by-Side Diff View
  'similar.compareToggle': '并排对比',
  'similar.compareTitle': '相似素材并排对比',
  'similar.sizeDelta': '体积差',
  'similar.dimLabel': '尺寸',
  'similar.sharedTags': '共同标签',
  'similar.missingTags': '可同步标签',
  'similar.syncTags': '一键同步标签到此素材',
  'similar.syncedTags': '已同步 {count} 个标签',
  'similar.noTagDiff': '标签已完全一致',

  // #24 Visual Smart Folder Rule Builder

  // #25 Search History & Save as Smart Folder
  'searchExt.removeRecent': '从历史记录中移除“{term}”',
  'searchExt.saveSmartInline': '保存为智能文件夹',

  // #26 Fast Vault Keyboard Flow Hint Pill
  'kbd.toggleHint': '键盘快捷键',
  'kbd.moveFocus': '移动焦点',
  'kbd.preview': '快速预览',
  'kbd.rate': '星级 1–5',
  'kbd.toggleSelect': '勾选',
  'kbd.focusSearch': '聚焦搜索',

  // #27 Enhanced Quick Capture

  // #28 Pinned / Favorites Quick Reorder Helper
  'pinned.title': '置顶空间与快捷入口',
  'pinned.moveUp': '上移',
  'pinned.moveDown': '下移',
  'pinned.unpin': '取消置顶',
  'pinned.restore': '恢复默认',
  'pinned.empty': '已取消全部置顶快捷入口。',
  'pinned.libraryAll': '全部素材',
  'pinned.curated': '精选阶段',
  'pinned.topRated': '高分素材 (4★+)',
  'pinned.search': '全局搜索',

  // #29 Filtered Vault Type/Size Breakdown Bar
  'stats.toggle': '资料库构成统计',
  'stats.totalSize': '共 {mb} MB',
  'stats.images': '{count} 图片',
  'stats.audio': '{count} 音频',
  'stats.video': '{count} 视频',
  'stats.interactive': '{count} 交互',
  'stats.docs': '{count} 文档',
  'stats.items': '已加载 {count} 项',
}

export const m20VaultCopy: Record<StudioLocale, Record<M20VaultKey, string>> = {
  en,
  'zh-CN': zhCN,
}

export function translateM20Vault(
  locale: StudioLocale,
  key: M20VaultKey,
  vars?: Record<string, string | number>,
): string {
  const dict = m20VaultCopy[locale] ?? en
  let text = dict[key] ?? en[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v))
    }
  }
  return text
}

export function useM20VaultT() {
  const locale = useI18nStore((s) => s.locale)
  return useMemo(
    () => (key: M20VaultKey, vars?: Record<string, string | number>) =>
      translateM20Vault(locale, key, vars),
    [locale],
  )
}
