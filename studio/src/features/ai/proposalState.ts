import { create } from 'zustand'
import { useUndoStore } from '../../state/undoStore'

const KEY = 'weft-dismissed-proposals'
const KEEP = 200

function read(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function write(ids: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids.slice(-KEEP)))
  } catch {
    // Without storage it is remembered until the page is closed.
  }
}

/** What was said no to, and which step on the undo list takes back what was applied. */
export const useProposalState = create<{
  dismissed: string[]
  undo: Record<string, { step: string; together: boolean }>
  dismiss: (ids: string[]) => void
  restore: (ids: string[]) => void
}>((set) => ({
  dismissed: read(),
  undo: {},
  dismiss: (ids) => set((state) => {
    const dismissed = [...state.dismissed.filter((id) => !ids.includes(id)), ...ids]
    write(dismissed)
    return { dismissed }
  }),
  restore: (ids) => set((state) => {
    const dismissed = state.dismissed.filter((id) => !ids.includes(id))
    write(dismissed)
    return { dismissed }
  }),
}))

/**
 * Whoever applies a change puts the way back on the undo list, without saying which proposal it was. So watch for the
 * next step that reads like it, and keep it with the proposals that were just sent.
 */
export function watchForUndo(ids: string[], reads: (label: string) => boolean) {
  const had = new Set(useUndoStore.getState().past.map((entry) => entry.id))
  const stop = useUndoStore.subscribe((state) => {
    const step = state.past.find((entry) => !had.has(entry.id) && entry.serverChangeId && reads(entry.label))
    if (!step) return
    stop()
    clearTimeout(timer)
    const kept = { step: step.id, together: ids.length > 1 }
    useProposalState.setState((now) => ({ undo: { ...now.undo, ...Object.fromEntries(ids.map((id) => [id, kept])) } }))
  })
  const timer = setTimeout(stop, 30_000)
}
