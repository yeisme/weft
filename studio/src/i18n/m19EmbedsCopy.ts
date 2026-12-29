// M19 Wave 2A · copy for what lies in a document: LaTeX, sanitized SVG, generated figures, sandboxed HTML
// pages and native video. The English dictionary is the source of truth; the zh-CN twin is typed
// `Record<key, string>` so a missing translation fails `tsc`. Agent-surface strings (Insert to doc,
// presets, slash hints) live in `m18AgentCopy` instead: that file is eager, this one loads with the
// lazy renderer chunk, and the two must not pull each other into the app shell.
import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

const en = {
  // LaTeX
  'math.copyTex': 'Copy TeX',
  'math.copyInline': 'Click to copy TeX',
  'math.copied': 'TeX copied',
  'math.errorTitle': 'This formula couldn’t be typeset',

  // Drawings
  'svg.caption': 'Drawing',
  'svg.showSource': 'Show source',
  'svg.showPreview': 'Show the drawing',
  'svg.inspect': 'Look closer',
  'svg.download': 'Download .svg',
  'svg.saveToVault': 'Save to the library',
  'svg.saving': 'Saving…',
  'svg.saved': 'Saved to the library',
  'svg.saveFailed': 'Couldn’t save the drawing',
  'svg.defaultTitle': 'AI-generated SVG',
  'svg.invalid': 'This SVG can’t be drawn safely, so here is its source.',
  'svg.sanitized': 'Unsafe parts left out: {count}',
  'svg.streaming': 'Still being drawn…',
  'svg.zoomIn': 'Zoom in',
  'svg.zoomOut': 'Zoom out',
  'svg.zoomReset': 'Fit to window',
  'svg.togglePaper': 'On white paper',
  'svg.more': 'More',

  // Generated figures
  'ui.badge': 'Results',
  'ui.copySource': 'Copy source',
  'ui.incomplete': 'This is not finished yet. Its source is below.',
  'ui.unavailable': 'This cannot be shown.',
  'ui.compareInvalid': 'The data of this comparison is not right, so here is its source.',
  'ui.showSource': 'Show source',
  'ui.showPreview': 'Show the result',
  'ui.invalid': 'This isn’t valid JSON yet, so here is its source.',
  'ui.streaming': 'Still being written…',
  'ui.unknown': '“{kind}” cannot be drawn yet, so here is its source.',
  'ui.empty': 'There is nothing in here yet.',

  // Small pages
  'html.badge': 'Small page',
  'html.showSource': 'Show source',
  'html.showPreview': 'Show the page',
  'html.expand': 'Make taller',
  'html.collapse': 'Make shorter',
  'html.frameTitle': 'Small page',
  'html.note': 'Runs on its own. Scripts may not run.',
  'html.tooLarge': 'This page is too large to run here, so here is its source.',

  // Films
  'video.untitled': 'Untitled video',
  'video.speed': 'Playback speed',
  'video.pip': 'Picture in picture',
  'video.inspect': 'Open details',
  'video.error': 'This video can’t be played here.',
  'video.label': 'Video',

  // On a page that was handed to somebody
  'handed.noPlay': 'can’t be played here',
} as const

export type EmbedsKey = keyof typeof en

const zhCN: Record<EmbedsKey, string> = {
  'math.copyTex': '复制 TeX',
  'math.copyInline': '点击复制 TeX',
  'math.copied': '已复制 TeX 公式',
  'math.errorTitle': '无法排版这个公式',

  'svg.caption': '矢量图',
  'svg.showSource': '看源码',
  'svg.showPreview': '看图',
  'svg.inspect': '放大看',
  'svg.download': '下载 .svg',
  'svg.saveToVault': '存入素材库',
  'svg.saving': '保存中…',
  'svg.saved': '已存入素材库',
  'svg.saveFailed': '没能存下这张图',
  'svg.defaultTitle': 'AI 生成的 SVG',
  'svg.invalid': '这张图没法安全地画出来，先给出源码。',
  'svg.sanitized': '略去了 {count} 处不安全的内容',
  'svg.streaming': '还在画…',
  'svg.zoomIn': '放大',
  'svg.zoomOut': '缩小',
  'svg.zoomReset': '适应窗口',
  'svg.togglePaper': '放在白纸上',
  'svg.more': '更多',

  'ui.badge': '结果',
  'ui.copySource': '复制源码',
  'ui.incomplete': '这段还没写完，下面是源码。',
  'ui.unavailable': '这段内容暂时显示不出来。',
  'ui.compareInvalid': '这组对照的数据不对，先给出源码。',
  'ui.showSource': '看源码',
  'ui.showPreview': '看结果',
  'ui.invalid': '这段 JSON 还不完整，先给出源码。',
  'ui.streaming': '还在写…',
  'ui.unknown': '还画不出“{kind}”这种内容，先给出源码。',
  'ui.empty': '这里还没有内容。',

  'html.badge': '小页面',
  'html.showSource': '看源码',
  'html.showPreview': '看页面',
  'html.expand': '拉高',
  'html.collapse': '收矮',
  'html.frameTitle': '小页面',
  'html.note': '隔离运行，脚本可能不执行',
  'html.tooLarge': '这个页面太大，没法在这里运行，先给出源码。',

  'video.untitled': '未命名视频',
  'video.speed': '播放速度',
  'video.pip': '画中画',
  'video.inspect': '查看详情',
  'video.error': '此视频无法在此处播放。',
  'video.label': '视频',

  'handed.noPlay': '这里不能播放',
}

export const embedsCopy = { en, 'zh-CN': zhCN } as const

export type EmbedsParams = Record<string, string | number>
export type EmbedsT = (key: EmbedsKey, params?: EmbedsParams) => string

export function translateEmbeds(locale: StudioLocale, key: EmbedsKey, params?: EmbedsParams): string {
  const raw: string = embedsCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

/** `et('svg.saveToVault')` — follows the studio locale, re-created only when it changes. */
export function useEmbedsT(): EmbedsT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<EmbedsT>(() => (key, params) => translateEmbeds(locale, key, params), [locale])
}
