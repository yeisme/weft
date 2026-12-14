import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Bilingual copy for M20 Lane 4 (Music Studio, Shell/Theme/Undo/Inbox, AI Workspace, Monetize, Sync).
 * `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // #43 Audio Equalizer Presets
  eqTitle: 'Equalizer',
  eqFlat: 'Flat',
  eqWarmPaper: 'Warm Paper',
  eqVocal: 'Vocal',
  eqLateNight: 'Late Night',
  eqStudio: 'Studio',
  eqBandsSummary: '{preset} · WebAudio EQ',

  // #44 Audio A-B Loop
  abLoopTitle: 'A-B Loop',
  abSetA: 'Set A',
  abSetB: 'Set B',
  abClear: 'Clear',
  abRangeLabel: 'A {a} -> B {b}',
  abWaitingB: 'A {a} · Set B',
  abDisabledHint: 'Set A & B to loop segment',

  // #45 Sleep / Focus Fade-Out Timer
  sleepTimerLabel: 'Sleep timer',
  sleepTimerOff: 'Off',
  sleepTimerMinutes: '{min}m',
  sleepTimerRemaining: '{time} left',
  sleepTimerCancel: 'Cancel timer',
  sleepTimerEndedToast: 'Sleep timer paused playback',

  // #46 Interactive LRC Lyrics Seek & Filter
  lyricsFilterPlaceholder: 'Filter lyrics…',
  lyricsClearFilter: 'Clear filter',
  lyricsNoMatch: 'No matching lyrics',
  lyricsSeekHint: 'Click any line to seek',

  // #47 Focus Pomodoro Micro-Timer
  pomodoroTitle: 'Focus Timer',
  pomodoroFocus: 'Focus',
  pomodoroBreak: 'Break',
  pomodoroStart: 'Start',
  pomodoroPause: 'Pause',
  pomodoroReset: 'Reset',
  pomodoroSyncMusic: 'Pause music on break',
  pomodoroFocusDone: 'Focus session complete! Time for a 5m break.',
  pomodoroBreakDone: 'Break complete! Ready to focus again.',

  // #48 Typography & Motion Preferences
  appearanceTypography: 'Typography',
  fontSans: 'Geometric Sans',
  fontSerif: 'Editorial Serif',
  fontSystem: 'System Native',
  appearanceMotion: 'Motion',
  reducedMotionLabel: 'Reduce motion',

  // #49 Global Undo / Change History Drawer
  historyRecentTitle: 'Recent Actions',
  historyUndoOne: 'Undo',
  historyRedoOne: 'Redo',
  historyEmpty: 'No recorded actions yet',

  // #50 Notification / Toast Inbox Popover
  inboxButtonLabel: 'Notifications',
  inboxTitle: 'Notification Inbox',
  inboxClearAll: 'Clear all',
  inboxEmpty: 'All caught up',
  inboxUnreadCount: '{count} unread',

  // #51 AI Prompt Library & Custom Personas
  promptLibButton: 'Prompts',
  promptLibTitle: 'Prompt Library',
  promptBuiltinGroup: 'Curated Templates',
  promptCustomGroup: 'Custom Prompts',
  promptSaveCurrent: 'Save Current',
  promptTitlePlaceholder: 'Prompt title…',
  promptBodyPlaceholder: 'Prompt template…',
  promptAddAction: 'Save',
  promptInsertAction: 'Insert',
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
  calcTitle: 'Revenue & License Studio',
  calcPriceLabel: 'List Price',
  calcFeeLabel: 'Platform Fee (%)',
  calcCurrencyLabel: 'Currency',
  calcNetLabel: 'Estimated Net',
  calcSalesVolume: 'Est. 100 sales',
  licenseTitle: 'License Snippet',
  licenseCopy: 'Copy LICENSE',
  licenseCopied: 'LICENSE copied',
  copyFailed: 'Copy failed. Please try again.',

  // #55 Sync Center Local Cache & Diagnostics Panel
  diagTitle: 'Local Cache & Diagnostics',
  diagQueryCache: 'Query Cache',
  diagMediaCache: 'Media Cache (weft-media-v1)',
  diagEntriesCount: '{count} entries',
  diagEstSize: '~{size}',
  diagPingBtn: 'Ping Vault',
  diagPingResult: '{ms} ms · {status}',
  diagClearMediaBtn: 'Clear Media Cache',
  diagClearMediaDone: 'Media cache cleared',
  diagRefreshBtn: 'Refresh',

  // #56 Searchable & Route-Aware Shortcuts Modal
  shortcutsFilterPlaceholder: 'Filter shortcuts…',
  shortcutsActiveRouteBadge: 'Current view',
  shortcutsNoResults: 'No matching shortcuts',
} as const

export type M20ShellAiKey = keyof typeof en

const zhCN: Record<M20ShellAiKey, string> = {
  // #43 Audio Equalizer Presets
  eqTitle: '均衡器',
  eqFlat: '原声 Flat',
  eqWarmPaper: '暖纸温润',
  eqVocal: '清晰人声',
  eqLateNight: '深夜低频',
  eqStudio: '监听 Studio',
  eqBandsSummary: '{preset} · WebAudio EQ',

  // #44 Audio A-B Loop
  abLoopTitle: 'A-B 循环',
  abSetA: '设起点 A',
  abSetB: '设终点 B',
  abClear: '清除',
  abRangeLabel: 'A {a} -> B {b}',
  abWaitingB: '起点 {a} · 待设 B',
  abDisabledHint: '设定 A/B 点循环片段',

  // #45 Sleep / Focus Fade-Out Timer
  sleepTimerLabel: '定时暂停',
  sleepTimerOff: '关闭',
  sleepTimerMinutes: '{min} 分钟',
  sleepTimerRemaining: '剩余 {time}',
  sleepTimerCancel: '取消定时',
  sleepTimerEndedToast: '定时已到，已暂停播放',

  // #46 Interactive LRC Lyrics Seek & Filter
  lyricsFilterPlaceholder: '筛选歌词…',
  lyricsClearFilter: '清除筛选',
  lyricsNoMatch: '没有匹配的歌词',
  lyricsSeekHint: '点击任意歌词跳转',

  // #47 Focus Pomodoro Micro-Timer
  pomodoroTitle: '专注计时',
  pomodoroFocus: '专注',
  pomodoroBreak: '休息',
  pomodoroStart: '开始',
  pomodoroPause: '暂停',
  pomodoroReset: '重置',
  pomodoroSyncMusic: '休息时联动暂停音乐',
  pomodoroFocusDone: '专注时段完成！休息 5 分钟吧。',
  pomodoroBreakDone: '休息结束！准备开始下一轮专注。',

  // #48 Typography & Motion Preferences
  appearanceTypography: '字体风格',
  fontSans: '几何无衬线',
  fontSerif: '衬线阅读',
  fontSystem: '系统原生',
  appearanceMotion: '动效偏好',
  reducedMotionLabel: '减弱动画',

  // #49 Global Undo / Change History Drawer
  historyRecentTitle: '最近操作',
  historyUndoOne: '撤销',
  historyRedoOne: '重做',
  historyEmpty: '暂无操作记录',

  // #50 Notification / Toast Inbox Popover
  inboxButtonLabel: '通知中心',
  inboxTitle: '通知收件箱',
  inboxClearAll: '全部清空',
  inboxEmpty: '暂无历史通知',
  inboxUnreadCount: '{count} 条未读',

  // #51 AI Prompt Library & Custom Personas
  promptLibButton: '提示词库',
  promptLibTitle: '提示词库',
  promptBuiltinGroup: '内置模板',
  promptCustomGroup: '自定义提示词',
  promptSaveCurrent: '保存当前输入',
  promptTitlePlaceholder: '提示词标题…',
  promptBodyPlaceholder: '提示词正文…',
  promptAddAction: '保存',
  promptInsertAction: '插入',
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
  calcTitle: '定价测算与协议生成',
  calcPriceLabel: '定价',
  calcFeeLabel: '平台抽成 (%)',
  calcCurrencyLabel: '货币',
  calcNetLabel: '预计净收入',
  calcSalesVolume: '预估 100 份',
  licenseTitle: '授权协议片段',
  licenseCopy: '复制 LICENSE',
  licenseCopied: '已复制 LICENSE 文本',
  copyFailed: '复制失败，请重试。',

  // #55 Sync Center Local Cache & Diagnostics Panel
  diagTitle: '本地缓存与诊断',
  diagQueryCache: '查询缓存',
  diagMediaCache: '媒体缓存 (weft-media-v1)',
  diagEntriesCount: '{count} 条',
  diagEstSize: '约 {size}',
  diagPingBtn: '检测延迟',
  diagPingResult: '{ms} ms · {status}',
  diagClearMediaBtn: '清理本地媒体缓存',
  diagClearMediaDone: '本地媒体缓存已清理',
  diagRefreshBtn: '刷新',

  // #56 Searchable & Route-Aware Shortcuts Modal
  shortcutsFilterPlaceholder: '搜索快捷键…',
  shortcutsActiveRouteBadge: '当前页面',
  shortcutsNoResults: '没有匹配的快捷键',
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
