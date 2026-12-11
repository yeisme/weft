import { useCallback, useState } from 'react'

export type LeftRailSectionKey = 'workspace' | 'smart' | 'folders' | 'creator' | 'types'

interface PersistedSections {
  v: 1
  open: Record<LeftRailSectionKey, boolean>
}

const STORAGE_KEY = 'weft-left-rail-sections:v1'

const DEFAULT_OPEN: Record<LeftRailSectionKey, boolean> = {
  workspace: true,
  smart: true,
  folders: true,
  creator: true,
  types: false,
}

function loadInitialSections(): Record<LeftRailSectionKey, boolean> {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_OPEN }
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_OPEN }
    const parsed = JSON.parse(raw) as Partial<PersistedSections>
    if (parsed?.v !== 1 || !parsed.open) return { ...DEFAULT_OPEN }
    return {
      workspace: typeof parsed.open.workspace === 'boolean' ? parsed.open.workspace : DEFAULT_OPEN.workspace,
      smart: typeof parsed.open.smart === 'boolean' ? parsed.open.smart : DEFAULT_OPEN.smart,
      folders: typeof parsed.open.folders === 'boolean' ? parsed.open.folders : DEFAULT_OPEN.folders,
      creator: typeof parsed.open.creator === 'boolean' ? parsed.open.creator : DEFAULT_OPEN.creator,
      types: typeof parsed.open.types === 'boolean' ? parsed.open.types : DEFAULT_OPEN.types,
    }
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
