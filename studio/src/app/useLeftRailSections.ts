import { useCallback, useState } from 'react'

export type LeftRailSectionKey = 'smart' | 'folders' | 'creator' | 'more'

interface PersistedSections {
  v: 1
  open: Record<LeftRailSectionKey, boolean>
}

const STORAGE_KEY = 'weft-left-rail-sections:v1'

const DEFAULT_OPEN: Record<LeftRailSectionKey, boolean> = {
  creator: true,
  folders: true,
  smart: true,
  more: true,
}
const KEYS = Object.keys(DEFAULT_OPEN) as LeftRailSectionKey[]

function loadInitialSections(): Record<LeftRailSectionKey, boolean> {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_OPEN }
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_OPEN }
    const parsed = JSON.parse(raw) as Partial<PersistedSections>
    if (parsed?.v !== 1 || !parsed.open) return { ...DEFAULT_OPEN }
    return Object.fromEntries(KEYS.map((key) => [key, typeof parsed.open?.[key] === 'boolean' ? parsed.open[key] : DEFAULT_OPEN[key]])) as Record<LeftRailSectionKey, boolean>
  } catch {
    return { ...DEFAULT_OPEN }
  }
}

export function useLeftRailSections() {
  const [open, setOpen] = useState<Record<LeftRailSectionKey, boolean>>(loadInitialSections)

  const toggle = useCallback((key: LeftRailSectionKey) => {
    setOpen((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      try {
        if (typeof localStorage !== 'undefined') {
          const payload: PersistedSections = { v: 1, open: next }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
        }
      } catch {
        // Ignore storage errors.
      }
      return next
    })
  }, [])

  return { open, toggle }
}
