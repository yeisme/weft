import { create } from 'zustand'

export const MAX_UNDO_ENTRIES = 30
export const WEFT_REGISTER_UNDO_EVENT = 'weft:register-undo'

export interface UndoEntryInput {
  id?: string
  label: string
  timestamp?: number
  undo: () => Promise<void> | void
  redo: () => Promise<void> | void
}

export interface UndoEntry {
  id: string
  label: string
  timestamp: number
  undo: () => Promise<void> | void
  redo: () => Promise<void> | void
}

export interface UndoStoreState {
  past: UndoEntry[]
  future: UndoEntry[]
  busy: boolean
  push: (entry: UndoEntryInput) => string
  undo: () => Promise<UndoEntry | null>
  redo: () => Promise<UndoEntry | null>
  clear: () => void
}

let undoSeq = 0

function makeEntry(input: UndoEntryInput): UndoEntry {
  return {
    id: input.id?.trim() || `undo-${Date.now()}-${++undoSeq}`,
    label: input.label.trim() || 'Action',
    timestamp: input.timestamp ?? Date.now(),
    undo: input.undo,
    redo: input.redo,
  }
}

export const useUndoStore = create<UndoStoreState>((set, get) => ({
  past: [],
  future: [],
  busy: false,

  push: (input) => {
    const entry = makeEntry(input)
    set((s) => ({
      past: [...s.past, entry].slice(-MAX_UNDO_ENTRIES),
      future: [],
    }))
    return entry.id
  },

  undo: async () => {
    const { past, busy } = get()
    if (busy || past.length === 0) return null
    const target = past[past.length - 1]
    set({
      past: past.slice(0, -1),
      busy: true,
    })
    try {
      await target.undo()
      set((s) => ({
        future: [...s.future, target].slice(-MAX_UNDO_ENTRIES),
        busy: false,
      }))
      return target
    } catch (err) {
      set((s) => ({
        past: [...s.past, target].slice(-MAX_UNDO_ENTRIES),
        busy: false,
      }))
      throw err
    }
  },

  redo: async () => {
    const { future, busy } = get()
    if (busy || future.length === 0) return null
    const target = future[future.length - 1]
    set({
      future: future.slice(0, -1),
      busy: true,
    })
    try {
      await target.redo()
      set((s) => ({
        past: [...s.past, target].slice(-MAX_UNDO_ENTRIES),
        busy: false,
      }))
      return target
    } catch (err) {
      set((s) => ({
        future: [...s.future, target].slice(-MAX_UNDO_ENTRIES),
        busy: false,
      }))
      throw err
    }
  },

  clear: () => set({ past: [], future: [], busy: false }),
}))

export function dispatchRegisterUndo(detail: UndoEntryInput): void {
  if (typeof window === 'undefined') {
    useUndoStore.getState().push(detail)
    return
  }
  window.dispatchEvent(new CustomEvent<UndoEntryInput>(WEFT_REGISTER_UNDO_EVENT, { detail }))
}

function handleRegisterUndoEvent(evt: Event): void {
  const custom = evt as CustomEvent<Partial<UndoEntryInput> | undefined>
  const detail = custom.detail
  if (!detail || typeof detail.undo !== 'function' || typeof detail.redo !== 'function') return
  useUndoStore.getState().push({
    id: detail.id,
    label: typeof detail.label === 'string' && detail.label.trim() ? detail.label : 'Action',
    timestamp: detail.timestamp,
    undo: detail.undo,
    redo: detail.redo,
  })
}

let bridgeInstalled = false

export function installUndoEventBridge(): () => void {
  if (typeof window === 'undefined') return () => {}
  if (bridgeInstalled) return () => {}
  bridgeInstalled = true
  window.addEventListener(WEFT_REGISTER_UNDO_EVENT, handleRegisterUndoEvent)
  return () => {
    window.removeEventListener(WEFT_REGISTER_UNDO_EVENT, handleRegisterUndoEvent)
    bridgeInstalled = false
  }
}

installUndoEventBridge()
