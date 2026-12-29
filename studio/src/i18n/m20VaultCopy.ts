// Words of the library, its panel and its exports. English is the source of truth for the keys, and zh-CN is typed by it,
// so missing translations fail `tsc`.
import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

const en = {
  // #17 JSZip Batch Export
  'zip.exporting': 'Packing {done}/{total}…',
  'zip.exportDone': 'Exported {count} assets to ZIP',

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
  'similar.syncedTags': 'Synced {count} tags',
  'similar.noTagDiff': 'Tags are already in sync',

  // #25 Search History & Save as Smart Folder
  'searchExt.removeRecent': 'Remove "{term}" from history',

  // #26 Fast Vault Keyboard Flow Hint Pill
  'kbd.toggleHint': 'Keyboard shortcuts',
  'kbd.moveFocus': 'Move focus',
  'kbd.preview': 'Quick Look',
  'kbd.rate': 'Rate 1–5',
  'kbd.toggleSelect': 'Select',
  'kbd.focusSearch': 'Search',
} as const

export type M20VaultKey = keyof typeof en

const zhCN: Record<M20VaultKey, string> = {
  // #17 JSZip Batch Export
  'zip.exporting': '正在打包 {done}/{total}…',
  'zip.exportDone': '已导出 {count} 个素材为 ZIP',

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
  'similar.syncedTags': '已同步 {count} 个标签',
  'similar.noTagDiff': '标签已完全一致',

  // #25 Search History & Save as Smart Folder
  'searchExt.removeRecent': '从历史记录中移除“{term}”',

  // #26 Fast Vault Keyboard Flow Hint Pill
  'kbd.toggleHint': '键盘快捷键',
  'kbd.moveFocus': '移动焦点',
  'kbd.preview': '快速预览',
  'kbd.rate': '星级 1–5',
  'kbd.toggleSelect': '勾选',
  'kbd.focusSearch': '聚焦搜索',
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
