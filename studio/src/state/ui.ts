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

export interface PreviewVarPreset {
  id: string
  name: string
  vars: Record<string, string>
  createdAt: string
}

export type AgentSurfaceMode = 'closed' | 'mini' | 'docked'
export type AgentSidebarTab = 'chat' | 'team' | 'providers'

export interface GitDiffDrawerState {
  open: boolean
  repoId?: string
  path?: string
}

export type StudioActionKind =
  | 'vault-import'
  | 'kit-create'
  | 'solution-create'
  | 'drama-create'
  | 'remote-add'
  | 'pack-import'

export interface StudioActionSignal {
  kind: StudioActionKind
  seq: number
}

const THEME_STORAGE_KEY = 'weft-studio-theme'
const CAPSULE_STORAGE_KEY = 'weft-studio-capsule-expanded'
const LOCKS_STORAGE_KEY = 'weft-studio-local-locks'
const LAST_SOLUTION_STORAGE_KEY = 'weft-studio-last-solution'
const PRESETS_STORAGE_KEY = 'weft-studio-preview-presets'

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

function loadInitialCapsuleExpanded(): boolean {
  const saved = safeGetStorage(CAPSULE_STORAGE_KEY)
  return saved === 'true'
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

function loadInitialLastSolution(): string | null {
  const saved = safeGetStorage(LAST_SOLUTION_STORAGE_KEY)
  return saved && saved.startsWith('/s/') ? saved : null
}

function loadInitialPresets(): Record<string, PreviewVarPreset[]> {
  const raw = safeGetStorage(PRESETS_STORAGE_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, PreviewVarPreset[]>
    }
  } catch {
    // Ignore malformed presets.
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
  capsuleExpanded: boolean
  sidebarCollapsed: boolean
  commandPaletteOpen: boolean
  utilityDrawerOpen: boolean
  jobsDrawerOpen: boolean
  shortcutsOpen: boolean
  gitDiffDrawer: GitDiffDrawerState
  studioActionSignal: StudioActionSignal | null
  lastSolutionRoute: string | null
  sseConnected: boolean
  daemonReadonly: boolean
  authLocked: boolean
  /** Local-only section locks keyed by fileKey. NEVER written to prompt files. */
  locks: Record<string, string[]>
  toasts: ToastItem[]
  jobs: Record<string, JobDTO>
  /** Test variables persisted across saves, keyed by repo/pkg/id/role/locale. */
  previewVars: Record<string, Record<string, string>>
  /** Named variable presets persisted in localStorage per solution/role scope. */
  previewPresets: Record<string, PreviewVarPreset[]>
  /** Optional subject kit reference_bindings_json staged from Kits Board for Compose / Designer. */
  pendingKitBindingsJson: string | null
  /** Optional subject kit id staged from Kits Board for Compose visual binding. */
  pendingKitId: string | null
  /** M7 Floating Agent Orb + Docked Right Sidebar state */
  agentMode: AgentSurfaceMode
  agentActiveTab: AgentSidebarTab
  activeAgentId: string
  agentSidebarWidth: number
  agentPromptDraft: string
  agentRunningCount: number
  mcpHubOpen: boolean

  setTheme: (theme: StudioTheme) => void
  toggleTheme: () => void
  setCapsuleExpanded: (expanded: boolean) => void
  toggleCapsuleExpanded: () => void
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setCommandPaletteOpen: (open: boolean) => void
  setUtilityDrawerOpen: (open: boolean) => void
  setJobsDrawerOpen: (open: boolean) => void
  setShortcutsOpen: (open: boolean) => void
  openGitDiffDrawer: (repoId?: string, path?: string) => void
  closeGitDiffDrawer: () => void
  triggerStudioAction: (kind: StudioActionKind) => void
  setLastSolutionRoute: (route: string) => void
  setSseConnected: (connected: boolean) => void
  setDaemonReadonly: (readonly: boolean) => void
  setAuthLocked: (locked: boolean) => void
  toggleLock: (fileKey: string, sectionId: string) => void
  isSectionLocked: (fileKey: string, sectionId: string) => boolean
  pushToast: (toast: Omit<ToastItem, 'id' | 'createdAt'>, durationMs?: number) => string
  dismissToast: (id: string) => void
  clearToasts: () => void
  upsertJob: (job: JobDTO) => void
  patchJob: (jobId: string, patch: Partial<JobDTO>) => void
  setPreviewVar: (scopeKey: string, name: string, value: string) => void
  setPreviewVarsBatch: (scopeKey: string, values: Record<string, string>) => void
  clearPreviewVars: (scopeKey: string) => void
  savePreviewPreset: (scopeKey: string, name: string, vars: Record<string, string>) => void
  deletePreviewPreset: (scopeKey: string, presetId: string) => void
  setPendingKitBindingsJson: (json: string | null, kitId?: string | null) => void
  setAgentMode: (mode: AgentSurfaceMode) => void
  toggleAgentSurface: () => void
  setAgentActiveTab: (tab: AgentSidebarTab) => void
  setActiveAgentId: (agentId: string) => void
  setAgentSidebarWidth: (width: number) => void
  setAgentPromptDraft: (draft: string) => void
  incrementAgentRunning: (delta: number) => void
  setMcpHubOpen: (open: boolean) => void
}

let toastSeq = 0
let actionSeq = 0

export const useUIStore = create<UIState>((set, get) => ({
  theme: loadInitialTheme(),
  capsuleExpanded: loadInitialCapsuleExpanded(),
  sidebarCollapsed: false,
  commandPaletteOpen: false,
  utilityDrawerOpen: false,
  jobsDrawerOpen: false,
  shortcutsOpen: false,
  gitDiffDrawer: { open: false },
  studioActionSignal: null,
  lastSolutionRoute: loadInitialLastSolution(),
  sseConnected: false,
  daemonReadonly: false,
  authLocked: false,
  locks: loadInitialLocks(),
  toasts: [],
  jobs: {},
  previewVars: {},
  previewPresets: loadInitialPresets(),
  pendingKitBindingsJson: null,
  pendingKitId: null,
  agentMode: 'closed',
  agentActiveTab: 'chat',
  activeAgentId: 'drama-director',
  agentSidebarWidth: 440,
  agentPromptDraft: '',
  agentRunningCount: 0,
  mcpHubOpen: false,

  setTheme: (theme) => {
    safeSetStorage(THEME_STORAGE_KEY, theme)
    applyThemeToDocument(theme)
    set({ theme })
  },

  toggleTheme: () => {
    const next: StudioTheme = get().theme === 'darkroom' ? 'light' : 'darkroom'
    get().setTheme(next)
  },

  setCapsuleExpanded: (expanded) => {
    safeSetStorage(CAPSULE_STORAGE_KEY, expanded ? 'true' : 'false')
    set({ capsuleExpanded: expanded })
  },

  toggleCapsuleExpanded: () => {
    const next = !get().capsuleExpanded
    get().setCapsuleExpanded(next)
  },

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setUtilityDrawerOpen: (open) => set({ utilityDrawerOpen: open }),
  setJobsDrawerOpen: (open) => set({ jobsDrawerOpen: open }),
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  openGitDiffDrawer: (repoId, path) =>
    set({ gitDiffDrawer: { open: true, repoId, path } }),
  closeGitDiffDrawer: () =>
    set((s) => ({ gitDiffDrawer: { ...s.gitDiffDrawer, open: false } })),
  triggerStudioAction: (kind) => set({ studioActionSignal: { kind, seq: ++actionSeq } }),

  setLastSolutionRoute: (route) => {
    if (!route.startsWith('/s/')) return
    safeSetStorage(LAST_SOLUTION_STORAGE_KEY, route)
    set({ lastSolutionRoute: route })
  },

  setSseConnected: (connected) => set({ sseConnected: connected }),
  setDaemonReadonly: (readonly) => set({ daemonReadonly: readonly }),
  setAuthLocked: (locked) => set({ authLocked: locked }),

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

  clearPreviewVars: (scopeKey) => {
    set((s) => {
      const next = { ...s.previewVars }
      delete next[scopeKey]
      return { previewVars: next }
    })
  },

  savePreviewPreset: (scopeKey, name, vars) => {
    const trimmed = name.trim()
    if (!trimmed) return
    set((s) => {
      const existing = s.previewPresets[scopeKey] ?? []
      const filtered = existing.filter((p) => p.name !== trimmed)
      const preset: PreviewVarPreset = {
        id: `preset-${Date.now()}`,
        name: trimmed,
        vars: { ...vars },
        createdAt: new Date().toISOString(),
      }
      const nextPresets = { ...s.previewPresets, [scopeKey]: [preset, ...filtered] }
      safeSetStorage(PRESETS_STORAGE_KEY, JSON.stringify(nextPresets))
      return { previewPresets: nextPresets }
    })
  },

  deletePreviewPreset: (scopeKey, presetId) => {
    set((s) => {
      const existing = s.previewPresets[scopeKey] ?? []
      const nextList = existing.filter((p) => p.id !== presetId)
      const nextPresets = { ...s.previewPresets, [scopeKey]: nextList }
      if (nextList.length === 0) delete nextPresets[scopeKey]
      safeSetStorage(PRESETS_STORAGE_KEY, JSON.stringify(nextPresets))
      return { previewPresets: nextPresets }
    })
  },

  setPendingKitBindingsJson: (json, kitId = null) =>
    set({ pendingKitBindingsJson: json, pendingKitId: json ? kitId ?? null : null }),
  setAgentMode: (mode) => set({ agentMode: mode }),
  toggleAgentSurface: () =>
    set((s) => ({
      agentMode: s.agentMode === 'closed' ? 'mini' : 'closed',
    })),
  setAgentActiveTab: (tab) => set({ agentActiveTab: tab }),
  setActiveAgentId: (agentId) => set({ activeAgentId: agentId }),
  setAgentSidebarWidth: (width) =>
    set({ agentSidebarWidth: Math.min(560, Math.max(380, Math.round(width))) }),
  setAgentPromptDraft: (draft) => set({ agentPromptDraft: draft }),
  incrementAgentRunning: (delta) =>
    set((s) => ({ agentRunningCount: Math.max(0, s.agentRunningCount + delta) })),
  setMcpHubOpen: (open) => set({ mcpHubOpen: open }),
}))
