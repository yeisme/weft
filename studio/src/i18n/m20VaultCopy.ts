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
  'qr.trigger': 'Share QR',
  'qr.title': 'Local Share QR',
  'qr.subtitle': 'Scan on your local network or copy the direct studio link.',
  'qr.copyLink': 'Copy link',
  'qr.copiedLink': 'Link copied',
  'qr.downloadSvg': 'Download .svg',
  'qr.downloadedSvg': 'QR card downloaded',
  'qr.qrAlt': 'QR code for {title}',
  'qr.generating': 'Generating QR code…',
  'qr.error': 'Couldn’t generate QR code',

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
  'adjust.trigger': 'Adjust image',
  'adjust.title': 'Quick Image Adjust',
  'adjust.subtitle': 'Offline canvas editor — rotate, flip, or apply tonal presets.',
  'adjust.rotateLeft': 'Rotate 90° left',
  'adjust.rotateRight': 'Rotate 90° right',
  'adjust.flipH': 'Flip horizontal',
  'adjust.reset': 'Reset',
  'adjust.presetOriginal': 'Original',
  'adjust.presetPaper': 'Paper warm',
  'adjust.presetBw': 'B&W',
  'adjust.presetContrast': 'High contrast',
  'adjust.downloadPng': 'Download .png',
  'adjust.saveCopy': 'Save as copy',
  'adjust.savingCopy': 'Saving copy…',
  'adjust.savedCopy': 'Saved adjusted copy to Vault',
  'adjust.loadError': 'Couldn’t load image for editing (check CORS or format)',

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
  'smartBuilder.title': 'Visual Rule Builder',
  'smartBuilder.mediaKind': 'Media type',
  'smartBuilder.stage': 'Stage',
  'smartBuilder.minRating': 'Min rating',
  'smartBuilder.any': 'Any',
  'smartBuilder.tagInclude': 'Include tag',
  'smartBuilder.tagPlaceholder': 'Add tag filter…',
  'smartBuilder.preview': 'Query preview',
  'smartBuilder.stars': '{count}+ stars',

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
  'captureExt.pasteHint': 'Tip: Press Cmd+V / Ctrl+V to paste an image from clipboard',
  'captureExt.pastedImage': 'Pasted image ready: {name}',
  'captureExt.clearPasted': 'Remove pasted image',
  'captureExt.queuedFiles': '{count} files queued',
  'captureExt.presetTags': 'Quick tags',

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
  'zip.exportDone': '已导出 {count} 个资产为 ZIP',
  'zip.exportFailed': '无法生成 ZIP 压缩包',
  'zip.manifestNote': '导出自 Weft 资料库',

  // #18 Share QR Modal
  'qr.trigger': '分享二维码',
  'qr.title': '本地分享二维码',
  'qr.subtitle': '在局域网设备扫码访问，或直接复制工作台链接。',
  'qr.copyLink': '复制链接',
  'qr.copiedLink': '已复制链接',
  'qr.downloadSvg': '下载 .svg 卡片',
  'qr.downloadedSvg': '已下载二维码卡片',
  'qr.qrAlt': '{title} 的二维码',
  'qr.generating': '正在生成二维码…',
  'qr.error': '无法生成二维码',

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
  'adjust.trigger': '快速修图',
  'adjust.title': '快速修图与滤镜',
  'adjust.subtitle': '离线画布编辑器 — 旋转、翻转或应用色调预设。',
  'adjust.rotateLeft': '向左旋转 90°',
  'adjust.rotateRight': '向右旋转 90°',
  'adjust.flipH': '水平翻转',
  'adjust.reset': '重置',
  'adjust.presetOriginal': '原图',
  'adjust.presetPaper': '暖纸色调',
  'adjust.presetBw': '黑白',
  'adjust.presetContrast': '高对比度',
  'adjust.downloadPng': '下载 .png',
  'adjust.saveCopy': '存为新资产',
  'adjust.savingCopy': '正在保存副本…',
  'adjust.savedCopy': '已将调整后的副本存为新资产',
  'adjust.loadError': '无法加载图片进行编辑（请检查格式或跨域权限）',

  // #23 Similar Assets Side-by-Side Diff View
  'similar.compareToggle': '并排对比',
  'similar.compareTitle': '相似资产并排对比',
  'similar.sizeDelta': '体积差',
  'similar.dimLabel': '尺寸',
  'similar.sharedTags': '共同标签',
  'similar.missingTags': '可同步标签',
  'similar.syncTags': '一键同步标签到此资产',
  'similar.syncedTags': '已同步 {count} 个标签',
  'similar.noTagDiff': '标签已完全一致',

  // #24 Visual Smart Folder Rule Builder
  'smartBuilder.title': '可视化规则构建器',
  'smartBuilder.mediaKind': '媒体类型',
  'smartBuilder.stage': '阶段',
  'smartBuilder.minRating': '最低星级',
  'smartBuilder.any': '不限',
  'smartBuilder.tagInclude': '包含标签',
  'smartBuilder.tagPlaceholder': '输入标签名…',
  'smartBuilder.preview': '查询表达式预览',
  'smartBuilder.stars': '{count} 星及以上',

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
  'captureExt.pasteHint': '提示：支持直接按 Cmd+V / Ctrl+V 粘贴剪贴板图片',
  'captureExt.pastedImage': '已粘贴图片：{name}',
  'captureExt.clearPasted': '移除粘贴的图片',
  'captureExt.queuedFiles': '已队列 {count} 个文件',
  'captureExt.presetTags': '预设标签',

  // #28 Pinned / Favorites Quick Reorder Helper
  'pinned.title': '置顶空间与快捷入口',
  'pinned.moveUp': '上移',
  'pinned.moveDown': '下移',
  'pinned.unpin': '取消置顶',
  'pinned.restore': '恢复默认',
  'pinned.empty': '已取消全部置顶快捷入口。',
  'pinned.libraryAll': '全部资产',
  'pinned.curated': '精选阶段',
  'pinned.topRated': '高分资产 (4★+)',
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
