import { useI18n, type StudioLocale } from './index'

export const LIBRARY_CRAFT_EN = {
  // Localized Media Kind Badges (zero uppercase raw enums)
  'card.mediaImage': 'Image',
  'card.mediaVideo': 'Video',
  'card.mediaAudio': 'Audio',
  'card.mediaInteractive': 'HTML',
  'card.mediaDocument': 'Doc',
  'card.mediaCode': 'Code',
  'card.interactiveBadge': 'Interactive',
  'card.markdownBadge': 'Markdown',
  'card.textBadge': 'Note',
  'card.webLink': 'Web Clip',
  'card.charCount': '{count} chars',
  'card.emptySnippet': 'No preview text yet',
  'card.playAudio': 'Play audio',
  'card.pauseAudio': 'Pause audio',
  'card.paletteHint': 'Extracted palette',

  // Asset Card Hover Dock
  'hover.quickLook': 'Quick Look',
  'hover.rate': 'Rate',
  'hover.rateStars': 'Rate {rating} stars',
  'hover.clearRating': 'Clear rating',
  'hover.advanceStage': 'Advance to {stage}',
  'hover.stageFinal': 'Final stage reached',
  'hover.sendToAgent': 'Send to Agent',
  'hover.copyRef': 'Copy weft:// ref',
  'hover.refCopied': 'Copied ref · {ref}',
  'hover.stageAdvancedToast': 'Moved to {stage} · {title}',

  // Library List & Controls
  'list.colTitle': 'Title',
  'list.colRating': 'Rating',
  'library.selectAssetAria': 'Select {title}',
  'library.filterColorAria': 'Filter color {hex}',
  'library.sortAssetsAria': 'Sort assets',

  // Tags Governance, Drag-to-Merge & Preview Drawer
  'tags.filterAll': 'All',
  'tags.filterPinned': 'Pinned',
  'tags.filterOrphans': 'Single-use (=1)',
  'tags.viewToggleAria': 'Tags view mode',
  'tags.filterTabsAria': 'Tag filter tabs',
  'tags.deleteGroupAria': 'Delete group {name}',
  'tags.groupForTagAria': 'Group for #{tag}',
  'tags.dragMergeOverlay': 'Drop to merge into #{target}',
  'tags.dragMergeHint': 'Drag any tag onto another to merge',
  'tags.openPreview': 'Preview tagged assets',
  'tags.orphanBadge': 'Single-use',
  'tags.drawerSubtitle': '{count} tagged assets',
  'tags.drawerOrphanNote': 'Used by only 1 asset — consider merging or removing',
  'tags.openFullLibrary': 'Open Full Filter in Library',
  'tags.openInLightbox': 'Quick Look',
  'tags.drawerLoading': 'Loading tagged assets…',
  'tags.drawerEmpty': 'No matching assets under this tag.',
  'tags.drawerAssetsError': 'Tagged assets are unavailable right now.',
  'tags.drawerAssetsRetry': 'Retry tagged assets',
  'tags.drawerClose': 'Close preview drawer',
  'tags.drawerRenamePlaceholder': 'New tag name…',
  'tags.drawerMergePlaceholder': 'Merge into tag…',
} as const

export type LibraryCraftCopyKey = keyof typeof LIBRARY_CRAFT_EN
export type LibraryCraftCopyDict = Record<LibraryCraftCopyKey, string>

export const LIBRARY_CRAFT_ZH_CN: LibraryCraftCopyDict = {
  // Localized Media Kind Badges (zero uppercase raw enums)
  'card.mediaImage': '图片',
  'card.mediaVideo': '视频',
  'card.mediaAudio': '音频',
  'card.mediaInteractive': '交互',
  'card.mediaDocument': '文档',
  'card.mediaCode': '代码',
  'card.interactiveBadge': '交互原型',
  'card.markdownBadge': 'Markdown',
  'card.textBadge': '笔记文档',
  'card.webLink': '网页剪藏',
  'card.charCount': '{count} 字',
  'card.emptySnippet': '暂无正文预览',
  'card.playAudio': '播放音频',
  'card.pauseAudio': '暂停音频',
  'card.paletteHint': '提取色板',

  // Asset Card Hover Dock
  'hover.quickLook': '全屏预览',
  'hover.rate': '点星评分',
  'hover.rateStars': '评为 {rating} 星',
  'hover.clearRating': '清除评分',
  'hover.advanceStage': '推进至「{stage}」',
  'hover.stageFinal': '已达最终阶段',
  'hover.sendToAgent': '发送给 Agent',
  'hover.copyRef': '复制 weft:// 引用',
  'hover.refCopied': '已复制引用 · {ref}',
  'hover.stageAdvancedToast': '已推进至「{stage}」· {title}',

  // Library List & Controls
  'list.colTitle': '标题',
  'list.colRating': '评分',
  'library.selectAssetAria': '选择 {title}',
  'library.filterColorAria': '按颜色筛选 {hex}',
  'library.sortAssetsAria': '素材排序',

  // Tags Governance, Drag-to-Merge & Preview Drawer
  'tags.filterAll': '全部',
  'tags.filterPinned': '已置顶',
  'tags.filterOrphans': '低频/单用 (=1)',
  'tags.viewToggleAria': '标签视图切换',
  'tags.filterTabsAria': '标签筛选分组',
  'tags.deleteGroupAria': '删除分组 {name}',
  'tags.groupForTagAria': '选择 #{tag} 的分组',
  'tags.dragMergeOverlay': '松开合并至 #{target}',
  'tags.dragMergeHint': '将任意标签拖到另一张卡片上即可直接合并',
  'tags.openPreview': '预览标签下的素材',
  'tags.orphanBadge': '单用',
  'tags.drawerSubtitle': '共 {count} 项关联素材',
  'tags.drawerOrphanNote': '仅被 1 项素材引用，建议合并至高频标签或清理',
  'tags.openFullLibrary': '在素材库打开完整筛选',
  'tags.openInLightbox': '全屏预览',
  'tags.drawerLoading': '正在载入关联素材…',
  'tags.drawerEmpty': '该标签下暂时没有匹配素材。',
  'tags.drawerAssetsError': '标签关联资产暂时不可用。',
  'tags.drawerAssetsRetry': '重试标签关联资产',
  'tags.drawerClose': '关闭预览抽屉',
  'tags.drawerRenamePlaceholder': '输入新标签名…',
  'tags.drawerMergePlaceholder': '输入目标标签名…',
}

const LIBRARY_CRAFT_DICTS: Record<StudioLocale, LibraryCraftCopyDict> = {
  'zh-CN': LIBRARY_CRAFT_ZH_CN,
  en: LIBRARY_CRAFT_EN,
}

export function formatLibraryCraftCopy(
  locale: StudioLocale,
  key: LibraryCraftCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = LIBRARY_CRAFT_DICTS[locale] ?? LIBRARY_CRAFT_ZH_CN
  const raw = dict[key] ?? LIBRARY_CRAFT_EN[key] ?? key
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (_, token: string) =>
    params[token] !== undefined ? String(params[token]) : `{${token}}`,
  )
}

export function localizeMediaBadge(
  locale: StudioLocale,
  mediaKind?: string,
  isCode = false,
): string {
  if (isCode) return formatLibraryCraftCopy(locale, 'card.mediaCode')
  switch ((mediaKind ?? '').toLowerCase()) {
    case 'image':
      return formatLibraryCraftCopy(locale, 'card.mediaImage')
    case 'video':
      return formatLibraryCraftCopy(locale, 'card.mediaVideo')
    case 'audio':
      return formatLibraryCraftCopy(locale, 'card.mediaAudio')
    case 'interactive':
      return formatLibraryCraftCopy(locale, 'card.mediaInteractive')
    default:
      return formatLibraryCraftCopy(locale, 'card.mediaDocument')
  }
}

export function useLibraryCraftT() {
  const { locale } = useI18n()
  const lct = (key: LibraryCraftCopyKey, params?: Record<string, string | number>) =>
    formatLibraryCraftCopy(locale, key, params)
  return { locale, isZh: locale === 'zh-CN', lct }
}
