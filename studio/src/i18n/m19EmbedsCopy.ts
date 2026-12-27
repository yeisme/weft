// M19 Wave 2A · copy for the rich embeds: LaTeX, sanitized SVG, generative UI cards, sandboxed HTML
// preview and native video. The English dictionary is the source of truth; the zh-CN twin is typed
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
  'math.label': 'Formula',

  // Fenced SVG
  'svg.badge': 'SVG',
  'svg.caption': 'Vector graphic',
  'svg.showSource': 'Source',
  'svg.showPreview': 'Preview',
  'svg.inspect': 'Inspect',
  'svg.download': 'Download .svg',
  'svg.saveToVault': 'Save to Vault',
  'svg.saving': 'Saving…',
  'svg.saved': 'Saved to Vault',
  'svg.saveFailed': 'Couldn’t save the SVG',
  'svg.defaultTitle': 'AI-generated SVG',
  'svg.invalid': 'This SVG can’t be drawn safely — showing the source instead.',
  'svg.sanitized': 'Removed {count} unsafe part(s)',
  'svg.lightboxTitle': 'SVG preview',
  'svg.alt': 'Rendered vector graphic',
  'svg.streaming': 'The SVG is still being written…',
  'svg.zoomIn': 'Zoom in',
  'svg.zoomOut': 'Zoom out',
  'svg.zoomReset': 'Fit to window',
  'svg.togglePaper': 'Toggle paper canvas',

  // weft-ui generative cards
  'ui.badge': 'Results',
  'ui.copySource': 'Copy source',
  'ui.incomplete': 'This block is incomplete. The source is shown below.',
  'ui.unavailable': 'This block could not be displayed.',
  'ui.compareInvalid': 'Invalid asset comparison data. Showing source.',
  'ui.showSource': 'Source',
  'ui.showPreview': 'Preview',
  'ui.invalid': 'This card isn’t valid JSON yet — showing the source.',
  'ui.streaming': 'The card is still being written…',
  'ui.unknown': 'Unsupported card type “{kind}” — showing the source.',
  'ui.empty': 'This card has no content yet.',
  'ui.chartAria': 'Bar chart: {title}',
  'ui.chartUntitled': 'Untitled chart',
  'ui.cellYes': 'Yes',

  // html-preview sandbox
  'html.badge': 'Sandboxed preview',
  'html.showSource': 'Source',
  'html.showPreview': 'Preview',
  'html.expand': 'Expand',
  'html.collapse': 'Collapse',
  'html.frameTitle': 'Sandboxed HTML preview',
  'html.note':
    'Isolated sandbox with no access to this app. The app’s security policy may stop scripts from running — the markup and styles still render.',
  'html.tooLarge': 'This preview is too large to run — showing the source.',

  // Native video embed
  'video.untitled': 'Untitled video',
  'video.speed': 'Playback speed',
  'video.speedOption': 'Play at {rate}×',
  'video.pip': 'Picture in picture',
  'video.inspect': 'Open details',
  'video.error': 'This video can’t be played here.',
  'video.label': 'Video',

} as const

export type EmbedsKey = keyof typeof en

const zhCN: Record<EmbedsKey, string> = {
  'math.copyTex': '复制 TeX',
  'math.copyInline': '点击复制 TeX',
  'math.copied': '已复制 TeX 公式',
  'math.errorTitle': '无法排版这个公式',
  'math.label': '公式',

  'svg.badge': 'SVG',
  'svg.caption': '矢量图',
  'svg.showSource': '源码',
  'svg.showPreview': '预览',
  'svg.inspect': '放大查看',
  'svg.download': '下载 .svg',
  'svg.saveToVault': '存入素材库',
  'svg.saving': '保存中…',
  'svg.saved': '已存入素材库',
  'svg.saveFailed': '保存 SVG 失败',
  'svg.defaultTitle': 'AI 生成的 SVG',
  'svg.invalid': '这段 SVG 无法被安全绘制，已改为显示源码。',
  'svg.sanitized': '已移除 {count} 处不安全内容',
  'svg.lightboxTitle': 'SVG 预览',
  'svg.alt': '已渲染的矢量图',
  'svg.streaming': 'SVG 仍在生成中…',
  'svg.zoomIn': '放大',
  'svg.zoomOut': '缩小',
  'svg.zoomReset': '适应窗口',
  'svg.togglePaper': '切换纸面画布',

  'ui.badge': '结果',
  'ui.copySource': '复制源码',
  'ui.incomplete': '内容不完整，已显示源码。',
  'ui.unavailable': '这段内容暂时无法显示。',
  'ui.compareInvalid': '素材对照数据无效，已显示源码。',
  'ui.showSource': '源码',
  'ui.showPreview': '预览',
  'ui.invalid': '这张卡片的 JSON 还不完整，先显示源码。',
  'ui.streaming': '卡片仍在生成中…',
  'ui.unknown': '暂不支持“{kind}”类型的卡片，已显示源码。',
  'ui.empty': '这张卡片还没有内容。',
  'ui.chartAria': '条形图：{title}',
  'ui.chartUntitled': '未命名图表',
  'ui.cellYes': '是',

  'html.badge': '沙箱预览',
  'html.showSource': '源码',
  'html.showPreview': '预览',
  'html.expand': '展开',
  'html.collapse': '收起',
  'html.frameTitle': '沙箱 HTML 预览',
  'html.note': '运行在隔离沙箱中，无法访问本应用。应用的安全策略可能会阻止脚本运行，页面结构与样式仍会正常显示。',
  'html.tooLarge': '这个预览过大，无法运行，已显示源码。',

  'video.untitled': '未命名视频',
  'video.speed': '播放速度',
  'video.speedOption': '以 {rate}× 播放',
  'video.pip': '画中画',
  'video.inspect': '查看详情',
  'video.error': '此视频无法在此处播放。',
  'video.label': '视频',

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
