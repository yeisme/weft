import { create } from 'zustand'

const EXPANDED = 'weft-expanded-folders'
const RECENT = 'weft-recent-folders'
const RECENT_KEPT = 4

function read(key: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function keep(key: string, ids: readonly string[]) {
  try { localStorage.setItem(key, JSON.stringify(ids)) } catch { /* works without */ }
}

interface FolderTreeState {
  /** Set by hand: true is open, false stays closed even above the current folder. */
  open: Record<string, boolean>
  /** Marked with ⌘ or ⇧. The folder on screen is not among them unless it was marked too. */
  marked: string[]
  /** The row that is a text field right now: a folder that gets another name, or a new one below `parentId`. */
  editing: { id: string } | { parentId: string } | null
  /** Where things were filed last, the latest first. */
  recent: string[]
  setOpen: (ids: readonly string[], on: boolean) => void
  mark: (ids: string[]) => void
  edit: (what: FolderTreeState['editing']) => void
  used: (id: string) => void
}

export const useFolderTree = create<FolderTreeState>((set) => ({
  open: Object.fromEntries(read(EXPANDED).map((id) => [id, true])),
  marked: [],
  editing: null,
  recent: read(RECENT),
  setOpen: (ids, on) => set((s) => {
    const open = { ...s.open, ...Object.fromEntries(ids.map((id) => [id, on])) }
    keep(EXPANDED, Object.keys(open).filter((id) => open[id]))
    return { open }
  }),
  mark: (marked) => set({ marked }),
  edit: (editing) => set({ editing }),
  used: (id) => set((s) => {
    const recent = [id, ...s.recent.filter((other) => other !== id)].slice(0, RECENT_KEPT)
    keep(RECENT, recent)
    return { recent }
  }),
}))

/** Starts a new folder right in the side bar. False when no side bar is on screen to do it in. */
export function newFolderInRail(parentId = ''): boolean {
  if (!document.querySelector('[data-folder-tree]')) return false
  if (parentId) useFolderTree.getState().setOpen([parentId], true)
  useFolderTree.getState().edit({ parentId })
  return true
}
