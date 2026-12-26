import type { AttachedEntity } from '../features/ai/agentEntities'
import type { FrontmatterEntry } from '../components/markdown/markdownBlocks'
import { create } from 'zustand'

export type StudioTheme = 'light' | 'dark' | 'sage' | 'sand' | 'midnight'
export type FontPairing = 'sans' | 'serif' | 'system'
export type LibraryViewMode = 'justified' | 'grid' | 'deck' | 'list' | 'ledger' | 'timeline'
export type CardScale = 'sm' | 'md' | 'lg'
export type InspectorTab = 'details' | 'ai'
export type RightDrawerMode = 'pinned' | 'collapsed'
/** The conversation, or everything the Agents did and do. */
export type AgentPanelView = 'thread' | 'activity'
export type AiDockTab = 'thread' | 'skills' | 'jobs'
export type CaptureTab = 'local' | 'url' | 'thought'
export type AuthModalTab = 'login' | 'headless'
export interface AuthModalState {
  open: boolean
  tab: AuthModalTab
  reasonFeature?: string
}
export type QuickCreateActionId =
  | 'menu'
  | 'local'
  | 'url'
  | 'task'
  | 'topic'
  | 'project'
  | 'smart_folder'
export type ToastTone = 'info' | 'success' | 'warning' | 'error'

export const STUDIO_THEMES: readonly StudioTheme[] = ['light', 'dark', 'sage', 'sand', 'midnight']
export const CARD_SCALES: readonly CardScale[] = ['sm', 'md', 'lg']

export interface ToastItem {
  id: string
  tone: ToastTone
  title: string
  description?: string
  /** One thing that can be done about it, as long as it is on screen. */
  action?: { label: string; run: () => void }
  createdAt: number
}

export interface UndoBannerState {
  changeId: string
  summary: string
}

/**
 * M19 reading-first layout: the `/build` document publishes this lightweight snapshot while its
 * editor is mounted, so shell surfaces that live outside the editor tree (the right drawer's
 * Document tab, the mobile backlinks sheet) can describe it without prop drilling.
 */
export interface ActiveBuildDocument {
  projectId: string
  title: string
  /** Visible YAML frontmatter rows (`icon` / `cover_y` are presentation keys and never listed). */
  frontmatterEntries: readonly FrontmatterEntry[]
  linkedAssetsCount: number
}

export interface ActivePrototypeContext {
  prototypeId: string
  prototypeTitle: string
  screenId: string
  screenTitle: string
  screenSlug: string
  device: string
}

function samePrototypeContext(
  a: ActivePrototypeContext | null,
  b: ActivePrototypeContext | null,
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.prototypeId === b.prototypeId &&
    a.prototypeTitle === b.prototypeTitle &&
    a.screenId === b.screenId &&
    a.screenTitle === b.screenTitle &&
    a.screenSlug === b.screenSlug &&
    a.device === b.device
  )
}

function sameBuildDocument(a: ActiveBuildDocument | null, b: ActiveBuildDocument | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.projectId === b.projectId &&
    a.title === b.title &&
    a.linkedAssetsCount === b.linkedAssetsCount &&
    a.frontmatterEntries.length === b.frontmatterEntries.length &&
    a.frontmatterEntries.every(
      (entry, i) =>
        entry.key === b.frontmatterEntries[i]?.key && entry.value === b.frontmatterEntries[i]?.value,
    )
  )
}

export interface SmartFolderModalState {
  open: boolean
  kind: 'smart' | 'folder'
  initialQuery?: string
  editingId?: string
  initialName?: string
  initialColor?: string
  parentId?: string
}

const THEME_STORAGE_KEY = 'weft-studio-theme'
const FONT_PAIRING_STORAGE_KEY = 'weft-font-pairing'
const REDUCED_MOTION_STORAGE_KEY = 'weft-reduced-motion'
const VIEW_STORAGE_KEY = 'weft-library-view'
const LEGACY_LAYOUT_STORAGE_KEY = 'weft-library-layout'
export const CARD_SCALE_STORAGE_KEY = 'weft-card-scale'
const RIGHT_DRAWER_MODE_KEY = 'weft-right-drawer-mode'
const RIGHT_DRAWER_WIDTH_KEY = 'weft-right-drawer-width'
const LEFT_DRAWER_WIDTH_KEY = 'weft-left-drawer-width'
const ACTIVE_AGENT_KEY = 'weft-active-agent-id'

export const LEFT_DRAWER_WIDTH_DEFAULT = 240
export const LEFT_DRAWER_WIDTH_MIN = 200
export const LEFT_DRAWER_WIDTH_MAX = 340

export const RIGHT_DRAWER_WIDTH_DEFAULT = 340
export const RIGHT_DRAWER_WIDTH_MIN = 280
export const RIGHT_DRAWER_WIDTH_MAX = 680

export function clampLeftDrawerWidth(width: number): number {
  if (!Number.isFinite(width)) return LEFT_DRAWER_WIDTH_DEFAULT
  return Math.min(LEFT_DRAWER_WIDTH_MAX, Math.max(LEFT_DRAWER_WIDTH_MIN, Math.round(width)))
}

export function getMaxLeftDrawerWidth(viewportWidth: number): number {
  return Math.min(LEFT_DRAWER_WIDTH_MAX, Math.max(LEFT_DRAWER_WIDTH_MIN, viewportWidth - 480))
}

export function startLeftDrawerDragResize(
  startX: number,
  startWidth: number,
  onWidth: (width: number) => void,
  onDone: () => void,
): () => void {
  const onMove = (evt: PointerEvent) => {
    const maxW = getMaxLeftDrawerWidth(typeof window !== 'undefined' ? window.innerWidth : 1440)
    const next = Math.min(maxW, Math.max(LEFT_DRAWER_WIDTH_MIN, Math.round(startWidth + (evt.clientX - startX))))
    onWidth(next)
  }
  const cleanup = () => {
    onDone()
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', cleanup)
    window.removeEventListener('pointercancel', cleanup)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', cleanup)
  window.addEventListener('pointercancel', cleanup)
  return cleanup
}

export function clampRightDrawerWidth(width: number): number {
  if (!Number.isFinite(width)) return RIGHT_DRAWER_WIDTH_DEFAULT
  return Math.min(RIGHT_DRAWER_WIDTH_MAX, Math.max(RIGHT_DRAWER_WIDTH_MIN, Math.round(width)))
}

export function getMaxRightDrawerWidth(viewportWidth: number): number {
  return Math.min(RIGHT_DRAWER_WIDTH_MAX, Math.max(RIGHT_DRAWER_WIDTH_MIN, viewportWidth - 440))
}

/**
 * True when the stage would be squeezed below 440px by a docked right drawer, so the drawer floats
 * over the stage instead. `leftWidth` is the visible left rail width (0 when it is collapsed).
 */
export function isRightDrawerOverlay(viewportWidth: number, leftWidth: number): boolean {
  return viewportWidth - leftWidth < 440 + RIGHT_DRAWER_WIDTH_MIN
}

export function startRightDrawerDragResize(
  startX: number,
  startWidth: number,
  onWidth: (width: number) => void,
  onDone: () => void,
): () => void {
  const onMove = (evt: PointerEvent) => {
    const maxW = getMaxRightDrawerWidth(typeof window !== 'undefined' ? window.innerWidth : 1440)
    const next = Math.min(maxW, Math.max(RIGHT_DRAWER_WIDTH_MIN, Math.round(startWidth + (startX - evt.clientX))))
    onWidth(next)
  }
  const cleanup = () => {
    onDone()
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', cleanup)
    window.removeEventListener('pointercancel', cleanup)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', cleanup)
  window.addEventListener('pointercancel', cleanup)
  return cleanup
}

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
  if (saved === 'sage' || saved === 'sand' || saved === 'midnight') return saved
  return 'light'
}

export function normalizeLibraryViewMode(raw: string | null): LibraryViewMode | null {
  if (raw === 'wall' || raw === 'gallery' || raw === 'justified') return 'justified'
  if (raw === 'grid' || raw === 'deck' || raw === 'list' || raw === 'ledger' || raw === 'timeline') {
    return raw
  }
  return null
}

export function loadInitialViewMode(): LibraryViewMode {
  const legacyLayout = safeGetStorage(LEGACY_LAYOUT_STORAGE_KEY)
  if (legacyLayout === 'deck' || legacyLayout === 'ledger' || legacyLayout === 'timeline') {
    return legacyLayout
  }
  return normalizeLibraryViewMode(safeGetStorage(VIEW_STORAGE_KEY)) ?? 'justified'
}

export function loadInitialCardScale(): CardScale {
  const saved = safeGetStorage(CARD_SCALE_STORAGE_KEY)
  if (saved === 'sm' || saved === 'md' || saved === 'lg') return saved
  return 'md'
}

function loadInitialRightDrawerMode(): RightDrawerMode {
  // A persisted desktop pin must not obscure the page when opened on a phone.
  if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches) return 'collapsed'
  const saved = safeGetStorage(RIGHT_DRAWER_MODE_KEY)
  if (saved === 'collapsed' || saved === 'pinned') return saved
  return 'collapsed'
}

function loadInitialLeftDrawerWidth(): number {
  const saved = safeGetStorage(LEFT_DRAWER_WIDTH_KEY)
  if (!saved) return LEFT_DRAWER_WIDTH_DEFAULT
  const parsed = Number(saved)
  return Number.isFinite(parsed) ? clampLeftDrawerWidth(parsed) : LEFT_DRAWER_WIDTH_DEFAULT
}

function loadInitialRightDrawerWidth(): number {
  const saved = safeGetStorage(RIGHT_DRAWER_WIDTH_KEY)
  if (!saved) return RIGHT_DRAWER_WIDTH_DEFAULT
  const parsed = Number(saved)
  return Number.isFinite(parsed) ? clampRightDrawerWidth(parsed) : RIGHT_DRAWER_WIDTH_DEFAULT
}

function loadInitialActiveAgentId(): string {
  const saved = safeGetStorage(ACTIVE_AGENT_KEY)
  return saved && saved.trim() ? saved.trim() : 'weft-byok'
}

export function applyThemeToDocument(theme: StudioTheme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme
  }
}

function loadInitialFontPairing(): FontPairing {
  const saved = safeGetStorage(FONT_PAIRING_STORAGE_KEY)
  if (saved === 'serif' || saved === 'system') return saved
  return 'sans'
}

function loadInitialReducedMotion(): boolean {
  return safeGetStorage(REDUCED_MOTION_STORAGE_KEY) === 'true'
}

export function applyFontPairingToDocument(pairing: FontPairing): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.fontPairing = pairing
  const stack =
    pairing === 'serif'
      ? 'ui-serif, Georgia, "Noto Serif SC", serif'
      : pairing === 'system'
        ? 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
        : '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Noto Sans SC", sans-serif'
  if (stack) {
    document.documentElement.style.setProperty('--font-sans', stack)
  } else {
    document.documentElement.style.removeProperty('--font-sans')
  }
}

export function applyReducedMotionToDocument(reduced: boolean): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.reducedMotion = reduced ? 'true' : 'false'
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

export interface StagedAgentDispatch {
  taskId: string
  taskTitle: string
  priority: string
  topicName?: string
  moduleName?: string
  prompt: string
  attachedAssets: Array<{ id: string; title: string; thumbUrl?: string }>
  agentId?: string
  entities?: AttachedEntity[]
  skillSlug?: string
}

export interface ComparisonChoice { id: string; title: string; sensitivity?: string }

export interface UIState {
  comparisonChoices: ComparisonChoice[] | null
  openAssetComparison: (assets: ComparisonChoice[]) => void
  stagedDispatch: StagedAgentDispatch | null
  dispatchingTaskId: string | null
  stageTaskDispatch: (payload: StagedAgentDispatch) => void
  clearStagedDispatch: () => void
  theme: StudioTheme
  fontPairing: FontPairing
  reducedMotion: boolean
  sidebarCollapsed: boolean
  leftDrawerPeeking: boolean
  leftDrawerWidth: number
  inspectorOpen: boolean
  inspectorTab: InspectorTab
  agentLocked: boolean
  /** What was taken out of the message. Both composers read it, so it stays out when the conversation moves. */
  agentScopeOff: string | null
  rightDrawerMode: RightDrawerMode
  rightDrawerPeeking: boolean
  rightDrawerWidth: number
  floatingComposerOpen: boolean
  agentContextPrompt: string | null
  agentFocusNonce: number
  activeAgentId: string
  activeSessionId: string | null
  aiDockTab: AiDockTab
  agentStreaming: boolean
  filterStripOpen: boolean
  viewMode: LibraryViewMode
  cardScale: CardScale
  selectedAssetId: string | null
  selectedAssetIds: string[]
  captureModalOpen: boolean
  captureModalTab: CaptureTab
  authModal: AuthModalState
  quickCreateOpen: boolean
  quickCreateAction: QuickCreateActionId
  smartFolderModal: SmartFolderModalState
  commandPaletteOpen: boolean
  shortcutsOpen: boolean
  undoBanner: UndoBannerState | null
  lastQueryMs: number | null
  sseConnected: boolean
  daemonReadonly: boolean
  authLocked: boolean
  zenMode: boolean
  topBarSlotMounted: boolean
  toasts: ToastItem[]
  toastHistory: ToastItem[]
  unreadToastCount: number
  /** The document currently open in `/build`, or `null` when no editor is mounted. */
  activeBuildDocument: ActiveBuildDocument | null
  /** Active Prototype Studio workbench context, or `null` when outside `/prototypes/:id`. */
  activePrototypeContext: ActivePrototypeContext | null
  /** Active Spatial Canvas board ID, or `null` when outside Canvas. */
  activeCanvasBoardId: string | null
  /** True once the in-page title has scrolled out of the document viewport (header shows it instead). */
  buildScrolledPastTitle: boolean

  setTheme: (theme: StudioTheme) => void
  toggleTheme: () => void
  setFontPairing: (pairing: FontPairing) => void
  setReducedMotion: (reduced: boolean) => void
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setLeftDrawerPeeking: (peeking: boolean) => void
  setLeftDrawerWidth: (width: number) => void
  setInspectorOpen: (open: boolean) => void
  toggleInspector: () => void
  setInspectorTab: (tab: InspectorTab) => void
  setRightDrawerMode: (mode: RightDrawerMode) => void
  setRightDrawerPeeking: (peeking: boolean) => void
  setRightDrawerWidth: (width: number) => void
  toggleRightDrawerMode: () => void
  openAiDock: () => void
  revealAiDrawer: (tab?: AiDockTab) => void
  /** What is unfolded above the Agent's box, over the page. */
  agentPanel: AgentPanelView | null
  /** The conversation lives in the right drawer instead. Remembered. */
  agentDocked: boolean
  setAgentPanel: (view: AgentPanelView | null) => void
  dockAgent: (docked: boolean) => void
  setFloatingComposerOpen: (open: boolean) => void
  toggleFloatingComposer: () => void
  setAgentContextPrompt: (prompt: string | null) => void
  /** Puts words into the Agent's box, and the keyboard with them. Sending is up to the person. */
  writeToAgent: (words: string) => void
  sendAssetToAgent: (assetId: string, prompt?: string) => void
  setActiveAgentId: (id: string) => void
  setActiveSessionId: (id: string | null) => void
  setAiDockTab: (tab: AiDockTab) => void
  setAgentStreaming: (streaming: boolean) => void
  toggleFilterStrip: () => void
  setViewMode: (mode: LibraryViewMode) => void
  setCardScale: (scale: CardScale) => void
  setSelectedAssetId: (id: string | null) => void
  toggleSelectAssetId: (id: string) => void
  setSelectedAssetIds: (ids: string[]) => void
  clearSelection: () => void
  openCaptureModal: (tab?: CaptureTab) => void
  closeCaptureModal: () => void
  openAuthModal: (tab?: AuthModalTab, reasonFeature?: string) => void
  closeAuthModal: () => void
  openQuickCreate: (action?: QuickCreateActionId) => void
  closeQuickCreate: () => void
  openSmartFolderModal: (opts?: Partial<Omit<SmartFolderModalState, 'open'>>) => void
  closeSmartFolderModal: () => void
  setCommandPaletteOpen: (open: boolean) => void
  setShortcutsOpen: (open: boolean) => void
  setUndoBanner: (banner: UndoBannerState | null) => void
  setLastQueryMs: (ms: number | null) => void
  setSseConnected: (connected: boolean) => void
  setDaemonReadonly: (readonly: boolean) => void
  setAuthLocked: (locked: boolean) => void
  setZenMode: (zen: boolean) => void
  toggleZenMode: () => void
  setTopBarSlotMounted: (mounted: boolean) => void
  setActiveBuildDocument: (doc: ActiveBuildDocument | null) => void
  setActivePrototypeContext: (ctx: ActivePrototypeContext | null) => void
  setActiveCanvasBoardId: (boardId: string | null) => void
  setBuildScrolledPastTitle: (past: boolean) => void
  pushToast: (toast: Omit<ToastItem, 'id' | 'createdAt'>, durationMs?: number) => string
  dismissToast: (id: string) => void
  clearToasts: () => void
  markToastHistoryRead: () => void
  clearToastHistory: () => void
}

let toastSeq = 0
const initialRightMode = loadInitialRightDrawerMode()

const AGENT_DOCKED_KEY = 'weft-agent-docked'
const AGENT_SESSION_KEY = 'weft-agent-session'
/** A phone has no box on the page. What puts something into it opens the conversation instead. */
const onPhone = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(max-width: 767px)').matches)
const stored = (key: string): string | null => { try { return localStorage.getItem(key) } catch { return null } }

export const useUIStore = create<UIState>((set, get) => ({
  stagedDispatch: null,
  dispatchingTaskId: null,
  stageTaskDispatch: (payload) => {
    if (get().dispatchingTaskId) return
    set({ stagedDispatch: payload, aiDockTab: 'thread' })
    if (onPhone()) get().revealAiDrawer('thread')
  },
  clearStagedDispatch: () => set({ stagedDispatch: null }),
  theme: loadInitialTheme(),
  fontPairing: loadInitialFontPairing(),
  reducedMotion: loadInitialReducedMotion(),
  sidebarCollapsed: false,
  leftDrawerPeeking: false,
  leftDrawerWidth: loadInitialLeftDrawerWidth(),
  inspectorOpen: initialRightMode === 'pinned',
  inspectorTab: 'details',
  agentLocked: false,
  agentScopeOff: null,
  comparisonChoices: null,
  openAssetComparison: assets => {
    if (get().daemonReadonly) return
    const unique = new Map(assets.map(({ id, title, sensitivity }) => [id, { id, title: title || id, ...(sensitivity === 'restricted' && { sensitivity }) }]))
    set({ comparisonChoices: Array.from(unique.values()) })
  },
  rightDrawerMode: initialRightMode,
  rightDrawerPeeking: false,
  rightDrawerWidth: loadInitialRightDrawerWidth(),
  floatingComposerOpen: false,
  agentContextPrompt: null,
  agentFocusNonce: 0,
  activeAgentId: loadInitialActiveAgentId(),
  activeSessionId: stored(AGENT_SESSION_KEY),
  aiDockTab: 'thread',
  agentStreaming: false,
  filterStripOpen: false,
  viewMode: loadInitialViewMode(),
  cardScale: loadInitialCardScale(),
  selectedAssetId: null,
  selectedAssetIds: [],
  captureModalOpen: false,
  captureModalTab: 'local',
  authModal: { open: false, tab: 'login' },
  quickCreateOpen: false,
  quickCreateAction: 'menu',
  smartFolderModal: { open: false, kind: 'smart' },
  commandPaletteOpen: false,
  shortcutsOpen: false,
  undoBanner: null,
  lastQueryMs: null,
  sseConnected: false,
  daemonReadonly: false,
  authLocked: false,
  zenMode: false,
  topBarSlotMounted: false,
  toasts: [],
  toastHistory: [],
  unreadToastCount: 0,
  activeBuildDocument: null,
  activePrototypeContext: null,
  activeCanvasBoardId: null,
  buildScrolledPastTitle: false,

  setTheme: (theme) => {
    safeSetStorage(THEME_STORAGE_KEY, theme)
    applyThemeToDocument(theme)
    set({ theme })
  },

  toggleTheme: () => {
    const idx = STUDIO_THEMES.indexOf(get().theme)
    const next = STUDIO_THEMES[(idx + 1) % STUDIO_THEMES.length] ?? 'light'
    get().setTheme(next)
  },

  setFontPairing: (fontPairing) => {
    safeSetStorage(FONT_PAIRING_STORAGE_KEY, fontPairing)
    applyFontPairingToDocument(fontPairing)
    set({ fontPairing })
  },

  setReducedMotion: (reducedMotion) => {
    safeSetStorage(REDUCED_MOTION_STORAGE_KEY, String(reducedMotion))
    applyReducedMotionToDocument(reducedMotion)
    set({ reducedMotion })
  },

  toggleSidebar: () =>
    set((s) => ({
      sidebarCollapsed: !s.sidebarCollapsed,
      leftDrawerPeeking: false,
    })),
  setSidebarCollapsed: (collapsed) =>
    set({
      sidebarCollapsed: collapsed,
      leftDrawerPeeking: false,
    }),
  setLeftDrawerPeeking: (peeking) => set({ leftDrawerPeeking: peeking }),

  setLeftDrawerWidth: (width) => {
    const next = clampLeftDrawerWidth(width)
    safeSetStorage(LEFT_DRAWER_WIDTH_KEY, String(next))
    set({ leftDrawerWidth: next })
  },

  setInspectorOpen: (open) => {
    const mode: RightDrawerMode = open ? 'pinned' : 'collapsed'
    safeSetStorage(RIGHT_DRAWER_MODE_KEY, mode)
    set({ inspectorOpen: open, rightDrawerMode: mode, rightDrawerPeeking: false })
  },

  toggleInspector: () => {
    const nextOpen = !(get().inspectorOpen && get().rightDrawerMode === 'pinned')
    get().setInspectorOpen(nextOpen)
  },

  setInspectorTab: (tab) => {
    safeSetStorage(RIGHT_DRAWER_MODE_KEY, 'pinned')
    set({
      inspectorTab: tab,
      inspectorOpen: true,
      rightDrawerMode: 'pinned',
      rightDrawerPeeking: false,
    })
  },

  setRightDrawerMode: (mode) => {
    safeSetStorage(RIGHT_DRAWER_MODE_KEY, mode)
    set({
      rightDrawerMode: mode,
      inspectorOpen: mode === 'pinned',
      rightDrawerPeeking: false,
    })
  },

  setRightDrawerPeeking: (peeking) => set({ rightDrawerPeeking: peeking }),

  setRightDrawerWidth: (width) => {
    const next = clampRightDrawerWidth(width)
    safeSetStorage(RIGHT_DRAWER_WIDTH_KEY, String(next))
    set({ rightDrawerWidth: next })
  },

  toggleRightDrawerMode: () => {
    const isPinned = get().rightDrawerMode === 'pinned' && get().inspectorOpen
    get().setRightDrawerMode(isPinned ? 'collapsed' : 'pinned')
  },

  openAiDock: () =>
    set((s) => {
      const isPinned = s.rightDrawerMode === 'pinned' && s.inspectorOpen
      if (isPinned && s.inspectorTab === 'ai') {
        safeSetStorage(RIGHT_DRAWER_MODE_KEY, 'collapsed')
        return { inspectorOpen: false, rightDrawerMode: 'collapsed', rightDrawerPeeking: false }
      }
      safeSetStorage(RIGHT_DRAWER_MODE_KEY, 'pinned')
      return {
        inspectorOpen: true,
        rightDrawerMode: 'pinned',
        rightDrawerPeeking: false,
        inspectorTab: 'ai',
      }
    }),

  agentPanel: null,
  agentDocked: stored(AGENT_DOCKED_KEY) === 'true',
  setAgentPanel: (view) => set({ agentPanel: view }),
  dockAgent: (docked) => {
    safeSetStorage(AGENT_DOCKED_KEY, String(docked))
    set({ agentDocked: docked })
    if (docked) get().revealAiDrawer('thread')
    else {
      if (get().inspectorTab === 'ai') get().setRightDrawerMode('collapsed')
      set({ agentPanel: 'thread', agentFocusNonce: get().agentFocusNonce + 1 })
    }
  },

  // Every "open the conversation" in Studio comes through here.
  revealAiDrawer: (tab = 'thread') => {
    if (tab === 'thread' && !get().agentDocked) {
      set({ agentPanel: 'thread', aiDockTab: 'thread' })
      return
    }
    safeSetStorage(RIGHT_DRAWER_MODE_KEY, 'pinned')
    set({
      inspectorTab: 'ai',
      aiDockTab: tab,
      inspectorOpen: true,
      rightDrawerMode: 'pinned',
      rightDrawerPeeking: false,
    })
  },

  setFloatingComposerOpen: (open) => set({ floatingComposerOpen: open }),
  toggleFloatingComposer: () => set((s) => ({ floatingComposerOpen: !s.floatingComposerOpen })),
  setAgentContextPrompt: (prompt) => set({ agentContextPrompt: prompt }),

  writeToAgent: (words) => {
    set((s) => ({ floatingComposerOpen: true, agentContextPrompt: words, agentFocusNonce: s.agentFocusNonce + 1 }))
    if (onPhone()) get().revealAiDrawer('thread')
  },
  sendAssetToAgent: (assetId, prompt) => {
    set((s) => ({
      selectedAssetId: assetId,
      agentScopeOff: null,
      floatingComposerOpen: true,
      agentContextPrompt: prompt !== undefined ? prompt : s.agentContextPrompt,
      agentFocusNonce: s.agentFocusNonce + 1,
    }))
    if (onPhone()) get().revealAiDrawer('thread')
  },

  setActiveAgentId: (id) => {
    const next = id.trim() || 'weft-byok'
    safeSetStorage(ACTIVE_AGENT_KEY, next)
    set({ activeAgentId: next })
  },

  setActiveSessionId: (id) => {
    if (id === get().activeSessionId) return
    try { if (id) localStorage.setItem(AGENT_SESSION_KEY, id); else localStorage.removeItem(AGENT_SESSION_KEY) } catch { /* only this window remembers it then */ }
    set({ activeSessionId: id, agentStreaming: false })
  },
  setAiDockTab: (tab) => set({ aiDockTab: tab }),
  setAgentStreaming: (streaming) => set({ agentStreaming: streaming }),

  toggleFilterStrip: () => set((s) => ({ filterStripOpen: !s.filterStripOpen })),

  setViewMode: (mode) => {
    safeSetStorage(VIEW_STORAGE_KEY, mode)
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(LEGACY_LAYOUT_STORAGE_KEY)
    } catch {
      // Ignore storage errors.
    }
    set({ viewMode: mode })
  },

  setCardScale: (scale) => {
    safeSetStorage(CARD_SCALE_STORAGE_KEY, scale)
    set({ cardScale: scale })
  },

  setSelectedAssetId: (id) => set({ selectedAssetId: id }),

  toggleSelectAssetId: (id) =>
    set((s) => {
      const exists = s.selectedAssetIds.includes(id)
      const next = exists
        ? s.selectedAssetIds.filter((item) => item !== id)
        : [...s.selectedAssetIds, id]
      // One thing that is ticked is the thing the details are about.
      return next.length === 1 ? { selectedAssetIds: next, selectedAssetId: next[0] } : { selectedAssetIds: next }
    }),

  setSelectedAssetIds: (ids) => set({ selectedAssetIds: ids }),
  clearSelection: () => set({ selectedAssetIds: [] }),

  openCaptureModal: (tab = 'local') => set({ captureModalOpen: true, captureModalTab: tab }),
  closeCaptureModal: () => set({ captureModalOpen: false }),

  openAuthModal: (tab = 'login', reasonFeature) =>
    set({ authModal: { open: true, tab, reasonFeature } }),
  closeAuthModal: () =>
    set((s) => ({ authModal: { ...s.authModal, open: false, reasonFeature: undefined } })),

  openQuickCreate: (action = 'menu') => set({ quickCreateOpen: true, quickCreateAction: action }),
  closeQuickCreate: () => set({ quickCreateOpen: false }),

  openSmartFolderModal: (opts) =>
    set({
      smartFolderModal: {
        open: true,
        kind: opts?.kind ?? 'smart',
        initialQuery: opts?.initialQuery,
        editingId: opts?.editingId,
        initialName: opts?.initialName,
        initialColor: opts?.initialColor,
        parentId: opts?.parentId,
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
  setZenMode: (zen) => set({ zenMode: zen }),
  toggleZenMode: () => set((s) => ({ zenMode: !s.zenMode })),
  setTopBarSlotMounted: (mounted) => set({ topBarSlotMounted: mounted }),
  // Value-compared so per-keystroke republishing is a no-op until a published field really changes.
  setActiveBuildDocument: (doc) =>
    set((s) => (sameBuildDocument(s.activeBuildDocument, doc) ? s : { activeBuildDocument: doc })),
  setActivePrototypeContext: (ctx) =>
    set((s) =>
      samePrototypeContext(s.activePrototypeContext, ctx) ? s : { activePrototypeContext: ctx },
    ),
  setActiveCanvasBoardId: (boardId) =>
    set((s) => (s.activeCanvasBoardId === boardId ? s : { activeCanvasBoardId: boardId })),
  setBuildScrolledPastTitle: (past) =>
    set((s) => (s.buildScrolledPastTitle === past ? s : { buildScrolledPastTitle: past })),

  pushToast: (toast, durationMs = 4200) => {
    const id = `toast-${Date.now()}-${++toastSeq}`
    const item: ToastItem = { ...toast, id, createdAt: Date.now() }
    set((s) => ({
      toasts: [...s.toasts.slice(-4), item],
      toastHistory: [item, ...s.toastHistory].slice(0, 20),
      unreadToastCount: Math.min(20, s.unreadToastCount + 1),
    }))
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

  markToastHistoryRead: () => set({ unreadToastCount: 0 }),

  clearToastHistory: () => set({ toastHistory: [], unreadToastCount: 0 }),
}))
