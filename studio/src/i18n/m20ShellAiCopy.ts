import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Bilingual copy for M20 Lane 4 (Music Studio, Shell/Theme/Undo/Inbox, AI Workspace, Monetize, Sync).
 * `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // #43 Audio Equalizer Presets
  eqTitle: 'Sound',
  eqFlat: 'As it is',
  eqWarmPaper: 'Warm',
  eqVocal: 'Voice',
  eqLateNight: 'Bass',
  eqStudio: 'Clear',

  // #44 Audio A-B Loop
  abLoopTitle: 'Repeat a part',
  abSetA: 'From here',
  abSetB: 'To here',
  abClear: 'Stop repeating',

  // #45 Sleep / Focus Fade-Out Timer
  sleepTimerLabel: 'Sleep timer',
  sleepTimerMinutes: '{min}m',
  sleepTimerCancel: 'Cancel timer',
  sleepTimerEndedToast: 'Sleep timer paused playback',

  // #46 Interactive LRC Lyrics Seek & Filter
  lyricsFilterPlaceholder: 'Filter lyrics…',
  lyricsClearFilter: 'Clear filter',
  lyricsNoMatch: 'No matching lyrics',
  lyricsSeekHint: 'Click any line to seek',

  // #47 Focus Pomodoro Micro-Timer
  pomodoroTitle: 'Focus Timer',

  // #48 Typography & Motion Preferences
  appearanceTypography: 'Typography',
  fontSans: 'Geometric Sans',
  fontSerif: 'Editorial Serif',
  fontSystem: 'System Native',
  reducedMotionLabel: 'Reduce motion',

  // #50 Notification / Toast Inbox Popover
  inboxButtonLabel: 'Notifications',
  inboxTitle: 'Notification Inbox',
  inboxEmpty: 'All caught up',
  inboxUnreadCount: '{count} unread',

  // #51 AI Prompt Library & Custom Personas
  promptBuiltinGroup: 'Curated Templates',
  promptCustomGroup: 'Custom Prompts',
  promptSaveCurrent: 'Save Current',
  promptTitlePlaceholder: 'Prompt title…',
  promptBodyPlaceholder: 'Prompt template…',
  promptAddAction: 'Save',
  promptDeleteAction: 'Delete',
  promptTplArch: 'Architecture Review',
  promptTplDistill: 'Content Distill',
  promptTplBilingual: 'Bilingual Polish',
  promptTplSvg: 'SVG Diagram',
  promptTplDataCard: 'Data Card',

  // #52 AI Reply Block Extractor Actions
  extractCopyBlock: 'Copy code',
  extractCopiedToast: 'Code block copied',
  extractCreateNote: 'Create Note',
  extractNoteCreatedToast: 'Note created from block',
  extractBlocksLabel: '{count} blocks',

  // #53 Live Context Token & Char Budget Meter
  budgetChars: '{count} chars',
  budgetTokens: '~{tokens} tok',
  budgetEntities: '{count} refs',
  budgetNearLimit: 'Near context budget',

  // #54 Monetize Pricing Calculator & License Generator
  copyFailed: 'Copy failed. Please try again.',

  // #55 Sync Center Local Cache & Diagnostics Panel
  diagTitle: 'Cache of this browser',
  diagQueryCache: 'Page data',
  diagMediaCache: 'Pictures and films',
  diagEntriesCount: '{count} entries',
  diagEstSize: '~{size}',
  diagPingBtn: 'Test',
  diagPingResult: '{ms} ms · {status}',
  diagClearMediaBtn: 'Clear',
  diagClearMediaDone: 'Cleared',
  diagRefreshBtn: 'Count again',

  // #56 Searchable & Route-Aware Shortcuts Modal
  shortcutsFilterPlaceholder: 'Filter shortcuts…',
} as const

export type M20ShellAiKey = keyof typeof en

const zhCN: Record<M20ShellAiKey, string> = {
  // #43 Audio Equalizer Presets
  eqTitle: '音色',
  eqFlat: '原声',
  eqWarmPaper: '温暖',
  eqVocal: '人声',
  eqLateNight: '低音',
  eqStudio: '清晰',

  // #44 Audio A-B Loop
  abLoopTitle: '循环一段',
  abSetA: '从这里',
  abSetB: '到这里',
  abClear: '不循环了',

  // #45 Sleep / Focus Fade-Out Timer
  sleepTimerLabel: '定时暂停',
  sleepTimerMinutes: '{min} 分钟',
  sleepTimerCancel: '取消定时',
  sleepTimerEndedToast: '定时已到，已暂停播放',

  // #46 Interactive LRC Lyrics Seek & Filter
  lyricsFilterPlaceholder: '筛选歌词…',
  lyricsClearFilter: '清除筛选',
  lyricsNoMatch: '没有匹配的歌词',
  lyricsSeekHint: '点击任意歌词跳转',

  // #47 Focus Pomodoro Micro-Timer
  pomodoroTitle: '专注计时',

  // #48 Typography & Motion Preferences
  appearanceTypography: '字体风格',
  fontSans: '几何无衬线',
  fontSerif: '衬线阅读',
  fontSystem: '系统原生',
  reducedMotionLabel: '减弱动画',

  // #50 Notification / Toast Inbox Popover
  inboxButtonLabel: '通知中心',
  inboxTitle: '通知收件箱',
  inboxEmpty: '暂无历史通知',
  inboxUnreadCount: '{count} 条未读',

  // #51 AI Prompt Library & Custom Personas
  promptBuiltinGroup: '内置模板',
  promptCustomGroup: '自定义提示词',
  promptSaveCurrent: '保存当前输入',
  promptTitlePlaceholder: '提示词标题…',
  promptBodyPlaceholder: '提示词正文…',
  promptAddAction: '保存',
  promptDeleteAction: '删除',
  promptTplArch: '架构评审',
  promptTplDistill: '内容提炼',
  promptTplBilingual: '双语润色',
  promptTplSvg: 'SVG 图解',
  promptTplDataCard: '数据卡片',

  // #52 AI Reply Block Extractor Actions
  extractCopyBlock: '复制代码块',
  extractCopiedToast: '代码块已复制',
  extractCreateNote: '生成新建笔记',
  extractNoteCreatedToast: '已从代码块生成笔记',
  extractBlocksLabel: '{count} 个代码块',

  // #53 Live Context Token & Char Budget Meter
  budgetChars: '{count} 字',
  budgetTokens: '约 {tokens} tok',
  budgetEntities: '{count} 引用',
  budgetNearLimit: '接近上下文预算',

  // #54 Monetize Pricing Calculator & License Generator
  copyFailed: '复制失败，请重试。',

  // #55 Sync Center Local Cache & Diagnostics Panel
  diagTitle: '浏览器里的缓存',
  diagQueryCache: '页面数据',
  diagMediaCache: '图片和视频',
  diagEntriesCount: '{count} 条',
  diagEstSize: '约 {size}',
  diagPingBtn: '测一下',
  diagPingResult: '{ms} ms · {status}',
  diagClearMediaBtn: '清空',
  diagClearMediaDone: '已清空',
  diagRefreshBtn: '刷新',

  // #56 Searchable & Route-Aware Shortcuts Modal
  shortcutsFilterPlaceholder: '搜索快捷键…',
}

export const m20ShellAiCopy = { 'zh-CN': zhCN, en } as const

export type M20ShellAiParams = Record<string, string | number>
export type M20ShellAiT = (key: M20ShellAiKey, params?: M20ShellAiParams) => string

export function translateM20ShellAi(
  locale: StudioLocale,
  key: M20ShellAiKey,
  params?: M20ShellAiParams,
): string {
  const raw: string = m20ShellAiCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useM20ShellAiT(): M20ShellAiT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<M20ShellAiT>(
    () => (key, params) => translateM20ShellAi(locale, key, params),
    [locale],
  )
}
