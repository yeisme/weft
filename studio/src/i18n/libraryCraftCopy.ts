import { useI18n, type StudioLocale } from './index'

export const LIBRARY_CRAFT_EN = {
  // Localized Media Kind Badges (zero uppercase raw enums)
  'card.mediaImage': 'Image',
  'card.mediaVideo': 'Video',
  'card.mediaAudio': 'Audio',
  'card.mediaInteractive': 'HTML',
  'card.mediaDocument': 'Doc',
  'card.mediaCode': 'Code',
  'card.playAudio': 'Play audio',
  'card.pauseAudio': 'Pause audio',

  // Asset Card Hover Dock
  'hover.sendToAgent': 'Send to Agent',
  'hover.stageAdvancedToast': 'Moved to {stage} · {title}',

  // Library List & Controls
  'library.selectAssetAria': 'Select {title}',
  'library.sortAssetsAria': 'Sort assets',

  // Tags Governance, Drag-to-Merge & Preview Drawer
  'tags.dragMergeOverlay': 'Drop to merge into #{target}',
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
  'card.playAudio': '播放音频',
  'card.pauseAudio': '暂停音频',

  // Asset Card Hover Dock
  'hover.sendToAgent': '发送给 Agent',
  'hover.stageAdvancedToast': '已推进至「{stage}」· {title}',

  // Library List & Controls
  'library.selectAssetAria': '选择 {title}',
  'library.sortAssetsAria': '素材排序',

  // Tags Governance, Drag-to-Merge & Preview Drawer
  'tags.dragMergeOverlay': '松开合并至 #{target}',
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
