import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Shared bilingual copy for M18 Wave 0 atomic primitives and common UI states.
 * `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  loading: 'Loading…',
  retry: 'Retry',
  clearFilters: 'Clear filters',
  close: 'Close',
  dismiss: 'Dismiss',
  cancel: 'Cancel',
  confirm: 'Confirm',
  emptyTitle: 'Nothing here yet',
  emptyBody: 'Items you add or capture will appear here.',
  filteredEmptyTitle: 'No matching items',
  filteredEmptyBody: 'Try adjusting or clearing your current filters.',
  errorTitle: 'Could not load content',
  errorBody: 'Something went wrong while loading this section.',
  shortcutHint: 'Shortcut {keys}',
  copiedValue: 'Copied {value}',
  zenEnter: 'Enter Zen mode',
  zenExit: 'Exit Zen mode',
  dragToDismiss: 'Pull down to dismiss',
  miniPlayerLabel: 'Now playing',
  themeMidnight: 'Midnight Slate',
} as const

export type M18CraftKey = keyof typeof en

const zhCN: Record<M18CraftKey, string> = {
  loading: '正在加载…',
  retry: '重试',
  clearFilters: '清除条件',
  close: '关闭',
  dismiss: '关闭',
  cancel: '取消',
  confirm: '确认',
  emptyTitle: '这里还没有内容',
  emptyBody: '你添加或采集的内容会出现在这里。',
  filteredEmptyTitle: '没有符合条件的内容',
  filteredEmptyBody: '尝试调整或清除当前的筛选条件。',
  errorTitle: '无法加载内容',
  errorBody: '加载这一部分时出现了问题。',
  shortcutHint: '快捷键 {keys}',
  copiedValue: '已复制 {value}',
  zenEnter: '进入专注模式',
  zenExit: '退出专注模式',
  dragToDismiss: '下拉关闭',
  miniPlayerLabel: '正在播放',
  themeMidnight: '午夜石青',
}

export const m18CraftCopy = { 'zh-CN': zhCN, en } as const

export type M18CraftParams = Record<string, string | number>
export type M18CraftT = (key: M18CraftKey, params?: M18CraftParams) => string

export function translateCraft(
  locale: StudioLocale,
  key: M18CraftKey,
  params?: M18CraftParams,
): string {
  const raw: string = m18CraftCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useCraftT(): M18CraftT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<M18CraftT>(
    () => (key, params) => translateCraft(locale, key, params),
    [locale],
  )
}
