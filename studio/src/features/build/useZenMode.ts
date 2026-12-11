import { useCallback, useEffect, useRef, useState } from 'react'
import { useUIStore } from '../../state/ui'
import { useDocsT } from '../../i18n/m18DocsCopy'

/**
 * Typed `weft-<name>:v1` localStorage preference (#28 paragraph focus, mirrors #26 shape).
 * Corrupt or unknown-version payloads fall back to `fallback` and are rewritten on next change.
 */
export function readJsonPreference<T extends { v: number }>(key: string, fallback: T, validate: (d: unknown) => d is T): T {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (!raw) return fallback
    const data: unknown = JSON.parse(raw)
    return validate(data) ? data : fallback
  } catch {
    return fallback
  }
}

export function writeJsonPreference<T extends { v: number }>(key: string, value: T): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignore storage quota or sandbox errors.
  }
}

export interface ZenFocusPreference {
  v: 1
  paragraphFocus: boolean
}

export const ZEN_FOCUS_KEY = 'weft-zen-focus:v1'
export const DEFAULT_ZEN_FOCUS: ZenFocusPreference = { v: 1, paragraphFocus: false }

function isZenFocus(d: unknown): d is ZenFocusPreference {
  return (
    typeof d === 'object' && d !== null && (d as ZenFocusPreference).v === 1 &&
    typeof (d as ZenFocusPreference).paragraphFocus === 'boolean'
  )
}

export function loadZenFocus(): ZenFocusPreference {
  return readJsonPreference(ZEN_FOCUS_KEY, DEFAULT_ZEN_FOCUS, isZenFocus)
}

export interface ZenModeApi {
  zenMode: boolean
  paragraphFocus: boolean
  setParagraphFocus: (next: boolean) => void
  toggle: () => void
  exit: () => void
  /** Message for an `aria-live` region; `null` when nothing changed. */
  announcement: string | null
}

/**
 * #28 Zen mode trigger (`⇧⌘F` in, `Esc` out). The shell (Lane 1) reads `useUIStore.zenMode` to
 * hide chrome; this hook only toggles the flag, persists the paragraph-focus preference and
 * reports a localized `aria-live` message.
 */
export function useZenMode(): ZenModeApi {
  const dt = useDocsT()
  const zenMode = useUIStore((s) => s.zenMode)
  const setZenMode = useUIStore((s) => s.setZenMode)
  const [paragraphFocus, setParagraphFocusState] = useState<ZenFocusPreference>(loadZenFocus)
  const [announcement, setAnnouncement] = useState<string | null>(null)
  const dtRef = useRef(dt)
  useEffect(() => {
    dtRef.current = dt
  })

  const toggle = useCallback(() => {
    const next = !useUIStore.getState().zenMode
    setZenMode(next)
    setAnnouncement(next ? dtRef.current('zenEntered') : dtRef.current('zenExited'))
  }, [setZenMode])

  const exit = useCallback(() => {
    if (!useUIStore.getState().zenMode) return
    setZenMode(false)
    setAnnouncement(dtRef.current('zenExited'))
  }, [setZenMode])

  const setParagraphFocus = useCallback((next: boolean) => {
    const pref: ZenFocusPreference = { v: 1, paragraphFocus: next }
    setParagraphFocusState(pref)
    writeJsonPreference(ZEN_FOCUS_KEY, pref)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        // Ignore while typing in a field so ⇧⌘F never steals a browser text shortcut mid-edit.
        const target = e.target as HTMLElement | null
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
        e.preventDefault()
        toggle()
      } else if (e.key === 'Escape' && useUIStore.getState().zenMode) {
        // Esc inside a field keeps its local meaning (close menu, finish block); zen only exits
        // when Esc is pressed on the document itself.
        const target = e.target as HTMLElement | null
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
        exit()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [exit, toggle])

  return { zenMode, paragraphFocus: paragraphFocus.paragraphFocus, setParagraphFocus, toggle, exit, announcement }
}
