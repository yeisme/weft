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

/** Only receipts from this invocation can claim the step returned by push. */
export function bindProposalUndo(ids: string[], step: string) {
  const kept = { step, together: ids.length > 1 }
  const { past, future } = useUndoStore.getState()
  const live = new Set([...past, ...future].map((entry) => entry.id))
  useProposalState.setState((now) => {
    const undo = Object.fromEntries(Object.entries(now.undo).filter(([, value]) => live.has(value.step)))
    for (const id of ids) undo[id] = kept
    return { undo }
  })
}
