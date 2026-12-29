import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Bilingual copy for M18 Wave 1 Lane 1 (Shell, chrome, mobile PWA & 5-theme switcher).
 * `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // Top bar & Display popover (#02)
  displayButton: 'Display',
  displayTitle: 'Display',
  queryTimingMs: 'Query took {ms} ms',
  readOnlyPill: 'Read-only',

  // Left rail & Pinned spaces (#03)
  settings: 'Appearance and language',
  language: 'Language',

  // Toast deck (#08)
  toastDismiss: 'Dismiss notification',
  toastRegionLabel: 'Notifications',
} as const

export type M18ShellKey = keyof typeof en

const zhCN: Record<M18ShellKey, string> = {
  // Top bar & Display popover (#02)
  displayButton: '显示',
  displayTitle: '显示',
  queryTimingMs: '本次查询 {ms} ms',
  readOnlyPill: '只读',

  // Left rail & Pinned spaces (#03)
  settings: '外观与语言',
  language: '语言',

  // Toast deck (#08)
  toastDismiss: '关闭通知',
  toastRegionLabel: '通知列表',
}

export const m18ShellCopy = { 'zh-CN': zhCN, en } as const

export type M18ShellParams = Record<string, string | number>
export type M18ShellT = (key: M18ShellKey, params?: M18ShellParams) => string

export function translateShell(
  locale: StudioLocale,
  key: M18ShellKey,
  params?: M18ShellParams,
): string {
  const raw: string = m18ShellCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useShellT(): M18ShellT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<M18ShellT>(
    () => (key, params) => translateShell(locale, key, params),
    [locale],
  )
}
