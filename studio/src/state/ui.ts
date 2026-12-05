import { create } from 'zustand'
import type { JobDTO } from '../api/types.gen'

export type StudioTheme = 'darkroom' | 'light'

export type ToastTone = 'info' | 'success' | 'warning' | 'error'

export interface ToastItem {
  id: string
  tone: ToastTone
  title: string
  description?: string
  createdAt: number
}

const THEME_STORAGE_KEY = 'weft-studio-theme'
const LOCKS_STORAGE_KEY = 'weft-studio-local-locks'

function safeGetStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value)
    }
  } catch {
    // Ignore storage quota or sandbox errors.
  }
}

function loadInitialTheme(): StudioTheme {
  const saved = safeGetStorage(THEME_STORAGE_KEY)
  return saved === 'light' ? 'light' : 'darkroom'
}

function loadInitialLocks(): Record<string, string[]> {
  const raw = safeGetStorage(LOCKS_STORAGE_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, string[]>
    }
  } catch {
    // Ignore malformed local state.
  }
  return {}
}

export function applyThemeToDocument(theme: StudioTheme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme
  }
}

const toastTimers = new Map<string, ReturnType<typeof setTimeout>>()

function clearToastTimer(id: string): void {
  const timer = toastTimers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    toastTimers.delete(id)
  }
}

export function clearAllToastTimers(): void {
  for (const timer of toastTimers.values()) {
    clearTimeout(timer)
  }
  toastTimers.clear()
}

export interface UIState {
  theme: StudioTheme
  sidebarCollapsed: boolean
  commandPaletteOpen: boolean
  jobsDrawerOpen: boolean
  sseConnected: boolean
  daemonReadonly: boolean
  /** Local-only section locks keyed by fileKey. NEVER written to prompt files. */
  locks: Record<string, string[]>
  toasts: ToastItem[]
  jobs: Record<string, JobDTO>
  /** Test variables persisted across saves, keyed by repo/pkg/id/role/locale. */
  previewVars: Record<string, Record<string, string>>

  setTheme: (theme: StudioTheme) => void
  toggleTheme: () => void
  toggleSidebar: () => void
  setCommandPaletteOpen: (open: boolean) => void
  setJobsDrawerOpen: (open: boolean) => void
  setSseConnected: (connected: boolean) => void
  setDaemonReadonly: (readonly: boolean) => void
  toggleLock: (fileKey: string, sectionId: string) => void
  isSectionLocked: (fileKey: string, sectionId: string) => boolean
  pushToast: (toast: Omit<ToastItem, 'id' | 'createdAt'>, durationMs?: number) => string
  dismissToast: (id: string) => void
  clearToasts: () => void
  upsertJob: (job: JobDTO) => void
  patchJob: (jobId: string, patch: Partial<JobDTO>) => void
  setPreviewVar: (scopeKey: string, name: string, value: string) => void
  setPreviewVarsBatch: (scopeKey: string, values: Record<string, string>) => void
}

let toastSeq = 0

export const useUIStore = create<UIState>((set, get) => ({
  theme: loadInitialTheme(),
  sidebarCollapsed: false,
  commandPaletteOpen: false,
  jobsDrawerOpen: false,
  sseConnected: false,
  daemonReadonly: false,
  locks: loadInitialLocks(),
  toasts: [],
  jobs: {},
  previewVars: {},

  setTheme: (theme) => {
    safeSetStorage(THEME_STORAGE_KEY, theme)
    applyThemeToDocument(theme)
    set({ theme })
  },

  toggleTheme: () => {
    const next: StudioTheme = get().theme === 'darkroom' ? 'light' : 'darkroom'
    get().setTheme(next)
  },

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setJobsDrawerOpen: (open) => set({ jobsDrawerOpen: open }),
  setSseConnected: (connected) => set({ sseConnected: connected }),
  setDaemonReadonly: (readonly) => set({ daemonReadonly: readonly }),

  toggleLock: (fileKey, sectionId) => {
    set((s) => {
      const existing = s.locks[fileKey] ?? []
      const has = existing.includes(sectionId)
      const nextList = has
        ? existing.filter((item) => item !== sectionId)
        : [...existing, sectionId]
      const nextLocks = { ...s.locks, [fileKey]: nextList }
      if (nextList.length === 0) {
        delete nextLocks[fileKey]
      }
      safeSetStorage(LOCKS_STORAGE_KEY, JSON.stringify(nextLocks))
      return { locks: nextLocks }
    })
  },

  isSectionLocked: (fileKey, sectionId) => {
    return (get().locks[fileKey] ?? []).includes(sectionId)
  },

  pushToast: (toast, durationMs = 4500) => {
    const id = `toast-${Date.now()}-${++toastSeq}`
    const item: ToastItem = { ...toast, id, createdAt: Date.now() }
    set((s) => ({ toasts: [...s.toasts.slice(-4), item] }))
    if (durationMs > 0) {
      const timer = setTimeout(() => {
        clearToastTimer(id)
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
      }, durationMs)
      toastTimers.set(id, timer)
    }
    return id
  },

  dismissToast: (id) => {
    clearToastTimer(id)
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  },

  clearToasts: () => {
    clearAllToastTimers()
    set({ toasts: [] })
  },

  upsertJob: (job) => {
    set((s) => ({ jobs: { ...s.jobs, [job.id]: job } }))
  },

  patchJob: (jobId, patch) => {
    set((s) => {
      const prev = s.jobs[jobId]
      const merged: JobDTO = prev
        ? { ...prev, ...patch }
        : {
            id: jobId,
            kind: patch.kind ?? 'validate',
            state: patch.state ?? 'running',
            progress: patch.progress ?? 0,
            created_at: new Date().toISOString(),
            ...patch,
          }
      return { jobs: { ...s.jobs, [jobId]: merged } }
    })
  },

  setPreviewVar: (scopeKey, name, value) => {
    set((s) => ({
      previewVars: {
        ...s.previewVars,
        [scopeKey]: {
          ...(s.previewVars[scopeKey] ?? {}),
          [name]: value,
        },
      },
    }))
  },

  setPreviewVarsBatch: (scopeKey, values) => {
    set((s) => ({
      previewVars: {
        ...s.previewVars,
        [scopeKey]: {
          ...(s.previewVars[scopeKey] ?? {}),
          ...values,
        },
      },
    }))
  },
}))
