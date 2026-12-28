import { useCallback, useState } from 'react'

export type LeftRailSectionKey = 'smart' | 'folders'

const STORAGE_KEY = 'weft-left-rail-sections:v1'

function load(): Record<LeftRailSectionKey, boolean> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { v?: number; open?: Partial<Record<LeftRailSectionKey, boolean>> }
    const open = saved.v === 1 ? saved.open : undefined
    return { folders: open?.folders !== false, smart: open?.smart !== false }
  } catch {
    return { folders: true, smart: true }
  }
}

/** Which parts of the side bar are folded in. It stays that way after a reload. */
export function useLeftRailSections() {
  const [open, setOpen] = useState(load)
  const toggle = useCallback((key: LeftRailSectionKey) => {
    setOpen((was) => {
      const next = { ...was, [key]: !was[key] }
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, open: next })) } catch { /* works without */ }
      return next
    })
  }, [])
  return { open, toggle }
}
