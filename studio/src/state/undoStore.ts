import { create } from 'zustand'

export const MAX_UNDO_ENTRIES = 60
export const COALESCE_WINDOW_MS = 1500
export const WEFT_REGISTER_UNDO_EVENT = 'weft:register-undo'

export type UndoScope = 'vault' | 'markdown' | 'canvas' | 'audio' | 'tasks' | 'system'

export interface UndoEntryInput {
  id?: string
  label: string
  scope?: UndoScope
  coalesceKey?: string
  serverChangeId?: string
  timestamp?: number
  undo: () => Promise<void> | void
  redo: () => Promise<void> | void
}

export interface UndoEntry {
  id: string
  label: string
  scope: UndoScope
  coalesceKey?: string
  serverChangeId?: string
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
  /** Takes back one step wherever it is in the list, for the button in its own notice. Nothing happens if it is gone. */
  undoStep: (id: string) => Promise<UndoEntry | null>
  jumpToPast: (countFromTop: number) => Promise<UndoEntry | null>
  jumpToFuture: (countFromTop: number) => Promise<UndoEntry | null>
  clear: () => void
}

/** Thrown by a step when nothing is left of what it changed. It leaves the list, or it would stand in the way of the ones before it. */
export class StepGone extends Error {}

const stays = (step: UndoEntry, err: unknown): UndoEntry[] => (err instanceof StepGone ? [] : [step])

let undoSeq = 0

function makeEntry(input: UndoEntryInput): UndoEntry {
  return {
    id: input.id?.trim() || `undo-${Date.now()}-${++undoSeq}`,
    label: input.label.trim() || 'Action',
    scope: input.scope ?? 'system',
    coalesceKey: input.coalesceKey,
    serverChangeId: input.serverChangeId,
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
    let id = entry.id
    set((s) => {
      const prev = s.past[s.past.length - 1]
      if (
        prev &&
        entry.coalesceKey &&
        prev.coalesceKey === entry.coalesceKey &&
        entry.timestamp - prev.timestamp <= COALESCE_WINDOW_MS
      ) {
        // Keep earliest undo (baseline before burst) and latest redo/timestamp/label.
        id = prev.id
        const merged: UndoEntry = {
          ...prev,
          label: entry.label,
          timestamp: entry.timestamp,
          redo: entry.redo,
          serverChangeId: entry.serverChangeId ?? prev.serverChangeId,
        }
        return {
          past: [...s.past.slice(0, -1), merged],
          future: [],
        }
      }
      return {
        past: [...s.past, entry].slice(-MAX_UNDO_ENTRIES),
        future: [],
      }
    })
    return id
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
        past: [...s.past, ...stays(target, err)].slice(-MAX_UNDO_ENTRIES),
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
        future: [...s.future, ...stays(target, err)].slice(-MAX_UNDO_ENTRIES),
        busy: false,
      }))
      throw err
    }
  },

  undoStep: async (id) => {
    const { past, busy } = get()
    const target = past.find((entry) => entry.id === id)
    if (busy || !target) return null
    set({ past: past.filter((entry) => entry !== target), busy: true })
    try {
      await target.undo()
      set((s) => ({ future: [...s.future, target].slice(-MAX_UNDO_ENTRIES), busy: false }))
      return target
    } catch (err) {
      set((s) => ({ past: [...s.past, ...stays(target, err)].slice(-MAX_UNDO_ENTRIES), busy: false }))
      throw err
    }
  },

  jumpToPast: async (countFromTop) => {
    let last: UndoEntry | null = null
    for (let i = 0; i <= countFromTop; i += 1) {
      const entry = await get().undo()
      if (!entry) break
      last = entry
    }
    return last
  },

  jumpToFuture: async (countFromTop) => {
    let last: UndoEntry | null = null
    for (let i = 0; i <= countFromTop; i += 1) {
      const entry = await get().redo()
      if (!entry) break
      last = entry
    }
    return last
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
    scope: detail.scope,
    coalesceKey: detail.coalesceKey,
    serverChangeId: detail.serverChangeId,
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
