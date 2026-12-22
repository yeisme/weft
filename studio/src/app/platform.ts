import { useMemo } from 'react'
import { host } from '../host'

export type DesktopPlatform = 'mac' | 'windows' | 'linux'
export type RuntimeHostKind = 'desktop' | 'web'

export interface PlatformInfo {
  platform: DesktopPlatform
  hostKind: RuntimeHostKind
  isDesktop: boolean
  isMac: boolean
  isWindows: boolean
  isLinux: boolean
  isDesktopMac: boolean
  isDesktopWinOrLinux: boolean
  modKey: '⌘' | 'Ctrl'
}

export interface NavigatorPlatformSource {
  userAgentData?: { platform?: string } | null
  platform?: string
  userAgent?: string
}

export function detectPlatform(nav?: NavigatorPlatformSource | null): DesktopPlatform {
  const source =
    nav === undefined
      ? typeof navigator !== 'undefined'
        ? (navigator as NavigatorPlatformSource)
        : null
      : nav
  const raw = (
    source?.userAgentData?.platform ||
    source?.platform ||
    source?.userAgent ||
    ''
  ).toLowerCase()

  if (/(mac|darwin|iphone|ipad|ipod)/.test(raw)) return 'mac'
  if (/win/.test(raw)) return 'windows'
  return 'linux'
}

export function getPlatformInfo(
  nav?: NavigatorPlatformSource | null,
  hostAdapterKind: 'mygo' | 'browser' = host.kind,
): PlatformInfo {
  const platform = detectPlatform(nav)
  const isDesktop = hostAdapterKind === 'mygo'
  const hostKind: RuntimeHostKind = isDesktop ? 'desktop' : 'web'
  const isMac = platform === 'mac'
  const isWindows = platform === 'windows'
  const isLinux = platform === 'linux'

  return {
    platform,
    hostKind,
    isDesktop,
    isMac,
    isWindows,
    isLinux,
    isDesktopMac: isDesktop && isMac,
    isDesktopWinOrLinux: isDesktop && !isMac,
    modKey: isMac ? '⌘' : 'Ctrl',
  }
}

export function usePlatformInfo(): PlatformInfo {
  return useMemo(() => getPlatformInfo(), [])
}

export function modKeyLabel(platform: DesktopPlatform = detectPlatform()): '⌘' | 'Ctrl' {
  return platform === 'mac' ? '⌘' : 'Ctrl'
}

const SPECIAL_KEY_LABELS: Record<string, { mac: string; other: string }> = {
  mod: { mac: '⌘', other: 'Ctrl' },
  cmd: { mac: '⌘', other: 'Ctrl' },
  meta: { mac: '⌘', other: 'Ctrl' },
  cmdorctrl: { mac: '⌘', other: 'Ctrl' },
  alt: { mac: '⌥', other: 'Alt' },
  option: { mac: '⌥', other: 'Alt' },
  shift: { mac: '⇧', other: 'Shift' },
}

export function formatShortcutKeys(
  keys: readonly string[],
  platform: DesktopPlatform = detectPlatform(),
): string[] {
  const isMac = platform === 'mac'
  return keys.map((key) => {
    const mapped = SPECIAL_KEY_LABELS[key.toLowerCase()]
    if (mapped) return isMac ? mapped.mac : mapped.other
    return key
  })
}

export function formatShortcutCombo(
  keys: readonly string[],
  platform: DesktopPlatform = detectPlatform(),
): string {
  const formatted = formatShortcutKeys(keys, platform)
  return platform === 'mac' ? formatted.join('') : formatted.join('+')
}

export function syncDocumentPlatformAttributes(
  info: PlatformInfo,
  root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null,
): void {
  if (!root) return
  root.dataset.platform = info.platform
  root.dataset.host = info.hostKind
}
