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
  errorTitle: 'Could not load content',
  errorBody: 'Something went wrong while loading this section.',
  shortcutHint: 'Shortcut {keys}',
  copiedValue: 'Copied {value}',
  dragToDismiss: 'Pull down to dismiss',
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
  errorTitle: '无法加载内容',
  errorBody: '加载这一部分时出现了问题。',
  shortcutHint: '快捷键 {keys}',
  copiedValue: '已复制 {value}',
  dragToDismiss: '下拉关闭',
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
