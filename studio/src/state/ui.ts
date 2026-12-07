import { create } from 'zustand'

export type StudioTheme = 'light' | 'dark'
export type LibraryViewMode = 'justified' | 'grid' | 'list'
export type InspectorTab = 'details' | 'ai'
export type CaptureTab = 'local' | 'url' | 'thought'
export type ToastTone = 'info' | 'success' | 'warning' | 'error'

export interface ToastItem {
  id: string
  tone: ToastTone
  title: string
  description?: string
  createdAt: number
}

export interface UndoBannerState {
  changeId: string
  summary: string
}

export interface SmartFolderModalState {
  open: boolean
  kind: 'smart' | 'folder'
  initialQuery?: string
  editingId?: string
  initialName?: string
  initialColor?: string
}

const THEME_STORAGE_KEY = 'weft-studio-theme'
const VIEW_STORAGE_KEY = 'weft-library-view'

function safeGetStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
  } catch {
    // Ignore storage quota or sandbox errors.
  }
}

function loadInitialTheme(): StudioTheme {
  const saved = safeGetStorage(THEME_STORAGE_KEY)
  if (saved === 'dark' || saved === 'darkroom') return 'dark'
  return 'light'
}

function loadInitialViewMode(): LibraryViewMode {
  const saved = safeGetStorage(VIEW_STORAGE_KEY)
  if (saved === 'grid' || saved === 'list' || saved === 'justified') return saved
  return 'justified'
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
  for (const timer of toastTimers.values()) clearTimeout(timer)
  toastTimers.clear()
}

export interface UIState {
  theme: StudioTheme
  sidebarCollapsed: boolean
  inspectorOpen: boolean
  inspectorTab: InspectorTab
  filterStripOpen: boolean
  viewMode: LibraryViewMode
  selectedAssetId: string | null
  selectedAssetIds: string[]
  captureModalOpen: boolean
  captureModalTab: CaptureTab
  smartFolderModal: SmartFolderModalState
  commandPaletteOpen: boolean
  shortcutsOpen: boolean
  undoBanner: UndoBannerState | null
  lastQueryMs: number | null
  sseConnected: boolean
  daemonReadonly: boolean
  authLocked: boolean
  toasts: ToastItem[]

  setTheme: (theme: StudioTheme) => void
  toggleTheme: () => void
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setInspectorOpen: (open: boolean) => void
  toggleInspector: () => void
  setInspectorTab: (tab: InspectorTab) => void
  openAiDock: () => void
  toggleFilterStrip: () => void
  setViewMode: (mode: LibraryViewMode) => void
  setSelectedAssetId: (id: string | null) => void
  toggleSelectAssetId: (id: string) => void
  setSelectedAssetIds: (ids: string[]) => void
  clearSelection: () => void
  openCaptureModal: (tab?: CaptureTab) => void
  closeCaptureModal: () => void
  openSmartFolderModal: (opts?: Partial<Omit<SmartFolderModalState, 'open'>>) => void
  closeSmartFolderModal: () => void
  setCommandPaletteOpen: (open: boolean) => void
  setShortcutsOpen: (open: boolean) => void
  setUndoBanner: (banner: UndoBannerState | null) => void
  setLastQueryMs: (ms: number | null) => void
  setSseConnected: (connected: boolean) => void
  setDaemonReadonly: (readonly: boolean) => void
  setAuthLocked: (locked: boolean) => void
  pushToast: (toast: Omit<ToastItem, 'id' | 'createdAt'>, durationMs?: number) => string
  dismissToast: (id: string) => void
  clearToasts: () => void
}

let toastSeq = 0

export const useUIStore = create<UIState>((set, get) => ({
  theme: loadInitialTheme(),
  sidebarCollapsed: false,
  inspectorOpen: true,
  inspectorTab: 'details',
  filterStripOpen: false,
  viewMode: loadInitialViewMode(),
  selectedAssetId: null,
  selectedAssetIds: [],
  captureModalOpen: false,
  captureModalTab: 'local',
  smartFolderModal: { open: false, kind: 'smart' },
  commandPaletteOpen: false,
  shortcutsOpen: false,
  undoBanner: null,
  lastQueryMs: null,
  sseConnected: false,
  daemonReadonly: false,
  authLocked: false,
  toasts: [],

  setTheme: (theme) => {
    safeSetStorage(THEME_STORAGE_KEY, theme)
    applyThemeToDocument(theme)
    set({ theme })
  },

  toggleTheme: () => {
    const next: StudioTheme = get().theme === 'light' ? 'dark' : 'light'
    get().setTheme(next)
  },

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  setInspectorOpen: (open) => set({ inspectorOpen: open }),
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  setInspectorTab: (tab) => set({ inspectorTab: tab, inspectorOpen: true }),
  openAiDock: () =>
    set((s) =>
      s.inspectorOpen && s.inspectorTab === 'ai'
        ? { inspectorOpen: false }
        : { inspectorOpen: true, inspectorTab: 'ai' },
    ),
  toggleFilterStrip: () => set((s) => ({ filterStripOpen: !s.filterStripOpen })),

  setViewMode: (mode) => {
    safeSetStorage(VIEW_STORAGE_KEY, mode)
    set({ viewMode: mode })
  },

  setSelectedAssetId: (id) => set({ selectedAssetId: id }),

  toggleSelectAssetId: (id) =>
    set((s) => {
      const exists = s.selectedAssetIds.includes(id)
      const next = exists
        ? s.selectedAssetIds.filter((item) => item !== id)
        : [...s.selectedAssetIds, id]
      return { selectedAssetIds: next }
    }),

  setSelectedAssetIds: (ids) => set({ selectedAssetIds: ids }),
  clearSelection: () => set({ selectedAssetIds: [] }),

  openCaptureModal: (tab = 'local') => set({ captureModalOpen: true, captureModalTab: tab }),
  closeCaptureModal: () => set({ captureModalOpen: false }),

  openSmartFolderModal: (opts) =>
    set({
      smartFolderModal: {
        open: true,
        kind: opts?.kind ?? 'smart',
        initialQuery: opts?.initialQuery,
        editingId: opts?.editingId,
        initialName: opts?.initialName,
        initialColor: opts?.initialColor,
      },
    }),

  closeSmartFolderModal: () =>
    set((s) => ({ smartFolderModal: { ...s.smartFolderModal, open: false } })),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  setUndoBanner: (banner) => set({ undoBanner: banner }),
  setLastQueryMs: (ms) => set({ lastQueryMs: ms }),
  setSseConnected: (connected) => set({ sseConnected: connected }),
  setDaemonReadonly: (readonly) => set({ daemonReadonly: readonly }),
  setAuthLocked: (locked) => set({ authLocked: locked }),

  pushToast: (toast, durationMs = 4200) => {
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
}))
