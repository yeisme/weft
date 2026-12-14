import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Shared bilingual copy for M18 Lane 2 — gallery cards, colour spectrum ribbon, drag ghost,
 * Quick Look (lightbox) 2.0, tinted audio cards and the phone asset sheet.
 * `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // Colour spectrum ribbon (#14)
  'ribbon.toggle': 'Colour spectrum',
  'ribbon.expand': 'Show colour spectrum',
  'ribbon.collapse': 'Hide colour spectrum',
  'ribbon.hueAria': 'Hue {deg}°, about {count} items',
  'ribbon.warm': 'Warm',
  'ribbon.cool': 'Cool',
  'ribbon.mono': 'Mono',
  'ribbon.clear': 'Clear colour',
  'ribbon.error': 'Colour data is unavailable.',
  'ribbon.unavailable': 'Retry colour data',

  // Colour swatch copy (#14)
  'swatch.copyAria': 'Copy {value}',
  'swatch.copied': 'Copied {value}',
  'swatch.filterAria': 'Filter by this colour',
  'swatch.filter': 'Filter',
  'swatch.formatAria': 'Colour value format',
  'swatch.formatHex': 'HEX',
  'swatch.formatRgb': 'RGB',
  'swatch.formatOklch': 'OKLCH',
  'folder.swatchAria': 'Colour {name}',

  // Cards (#10–#13)
  'card.ratingAria': 'Rated {rating} of 5',
  'card.videoDurationAria': 'Duration {duration}',
  'card.noteAria': 'Note',
  'card.copySource': 'Copy source',
  'card.sourceCopied': 'Source copied',
  'card.openOriginal': 'Open original page',
  'card.openOriginalAria': 'Open {domain} in a new tab',
  'card.noExcerpt': 'No excerpt captured yet',

  // Drag stack ghost (#15)
  'drag.count': '{count} items',
  'drag.ghostAria': 'Dragging {count} items',

  // Quick Look 2.0 (#16)
  'lightbox.close': 'Close Quick Look',
  'lightbox.prev': 'Previous asset',
  'lightbox.next': 'Next asset',
  'lightbox.position': '{index} of {total}',
  'lightbox.filmstrip': 'Filmstrip',
  'lightbox.filmstripItem': 'Show {title}',
  'lightbox.zoomPill': 'Zoom {percent}%. Press ⌘0 to reset.',
  'lightbox.zoomFit': 'Fit',
  'lightbox.zoomIn': 'Zoom in',
  'lightbox.zoomOut': 'Zoom out',
  'lightbox.zoomResetAria': 'Reset zoom (⌘0)',
  'lightbox.backdropAria': 'Backdrop',
  'lightbox.backdropAmbient': 'Ambient',
  'lightbox.compareBefore': 'Before',
  'lightbox.compareAfter': 'After',
  'lightbox.rate': 'Rate {rating} stars',
  'lightbox.rateShortcutHint':
    '←/→ to step · 0–5 to rate (0 clears) · ⌘0 resets zoom · I toggles the inspector · Space closes',
  'lightbox.inspectorSheet': 'Asset details',

  // Tinted audio card (#22)
  'audio.fullscreen': 'Open in the full-screen player',
  'audio.seekAria': 'Playback position',
  'audio.durationAria': 'Duration {duration}',

  // Phone asset sheet (#45)
  'sheet.title': 'Asset details',
  'sheet.close': 'Close asset details',
  'sheet.openQuickLook': 'Open Quick Look',
  'sheet.playInMiniPlayer': 'Play in mini-player',
  'sheet.addTag': 'Add tag',
  'sheet.colours': 'Colours',
  'sheet.stage': 'Stage',
  'sheet.rating': 'Rating',

  // Inspector
  'inspector.title': 'Title',
  'inspector.rate': 'Rate {rating} stars',
  'inspector.rating': 'Rating',
} as const

export type M18GalleryKey = keyof typeof en

const zhCN: Record<M18GalleryKey, string> = {
  // 色谱吸管筛选条
  'ribbon.toggle': '色谱',
  'ribbon.expand': '展开色谱',
  'ribbon.collapse': '收起色谱',
  'ribbon.hueAria': '色相 {deg}°，约 {count} 项',
  'ribbon.warm': '暖色',
  'ribbon.cool': '冷色',
  'ribbon.mono': '单色',
  'ribbon.clear': '清除颜色',
  'ribbon.error': '颜色数据暂时不可用。',
  'ribbon.unavailable': '重试颜色数据',

  // 色值复制
  'swatch.copyAria': '复制 {value}',
  'swatch.copied': '已复制 {value}',
  'swatch.filterAria': '按此色筛选',
  'swatch.filter': '筛选',
  'swatch.formatAria': '色值格式',
  'swatch.formatHex': 'HEX',
  'swatch.formatRgb': 'RGB',
  'swatch.formatOklch': 'OKLCH',
  'folder.swatchAria': '颜色 {name}',

  // 卡片
  'card.ratingAria': '评分 {rating} / 5',
  'card.videoDurationAria': '时长 {duration}',
  'card.noteAria': '笔记',
  'card.copySource': '复制源码',
  'card.sourceCopied': '已复制源码',
  'card.openOriginal': '打开原网页',
  'card.openOriginalAria': '在新标签页打开 {domain}',
  'card.noExcerpt': '还没有摘要',

  // 叠层拖拽幽灵
  'drag.count': '{count} 项',
  'drag.ghostAria': '正在拖拽 {count} 项',

  // 快速查看 2.0
  'lightbox.close': '关闭快速查看',
  'lightbox.prev': '上一项',
  'lightbox.next': '下一项',
  'lightbox.position': '第 {index} / {total} 项',
  'lightbox.filmstrip': '胶片条',
  'lightbox.filmstripItem': '显示 {title}',
  'lightbox.zoomPill': '缩放 {percent}%，按 ⌘0 复位',
  'lightbox.zoomFit': '适配',
  'lightbox.zoomIn': '放大',
  'lightbox.zoomOut': '缩小',
  'lightbox.zoomResetAria': '复位缩放（⌘0）',
  'lightbox.backdropAria': '背景',
  'lightbox.backdropAmbient': '环境光',
  'lightbox.compareBefore': '对比图',
  'lightbox.compareAfter': '成品图',
  'lightbox.rate': '评为 {rating} 星',
  'lightbox.rateShortcutHint': '←/→ 切换 · 0–5 评分（0 清除）· ⌘0 复位缩放 · I 检视栏 · Space 关闭',
  'lightbox.inspectorSheet': '资产详情',

  // 封面取色音频卡
  'audio.fullscreen': '全屏播放',
  'audio.seekAria': '播放进度',
  'audio.durationAria': '时长 {duration}',

  // 手机资产详情 Sheet
  'sheet.title': '资产详情',
  'sheet.close': '关闭资产详情',
  'sheet.openQuickLook': '打开快速查看',
  'sheet.playInMiniPlayer': '在迷你播放器中播放',
  'sheet.addTag': '添加标签',
  'sheet.colours': '颜色',
  'sheet.stage': '阶段',
  'sheet.rating': '评分',

  // 检视栏
  'inspector.title': '标题',
  'inspector.rate': '评为 {rating} 星',
  'inspector.rating': '评分',
}

export const m18GalleryCopy = { 'zh-CN': zhCN, en } as const

export type M18GalleryParams = Record<string, string | number>

export function translateGallery(
  locale: StudioLocale,
  key: M18GalleryKey,
  params?: M18GalleryParams,
): string {
  const raw: string = m18GalleryCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useGalleryT() {
  const locale = useI18nStore((state) => state.locale)
  return useMemo(
    () => (key: M18GalleryKey, params?: M18GalleryParams) => translateGallery(locale, key, params),
    [locale],
  )
}
