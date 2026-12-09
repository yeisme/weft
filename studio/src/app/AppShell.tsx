import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Lock, RotateCcw, X } from 'lucide-react'
import { createAuthSession, getAuthStatus } from '../api/endpoints/auth'
import { undoChange } from '../api/endpoints/changes'
import { isWeftAPIError, setSessionToken } from '../api/client'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { FloatingAgentBar } from '../features/ai/FloatingAgentBar'
import { AuthModal } from '../features/auth/AuthModal'
import { host } from '../host'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { installUndoEventBridge, useUndoStore } from '../state/undoStore'
import { LeftDrawerHost } from './LeftDrawerHost'
import { RightDrawerHost } from './RightDrawerHost'
import { TopQueryBar } from './TopQueryBar'
import { parseLibraryUrlParams } from './router'

const QuickCaptureModal = lazy(() =>
  import('../features/vault/QuickCaptureModal').then((m) => ({ default: m.QuickCaptureModal })),
)
const QuickCreateModal = lazy(() =>
  import('./QuickCreateModal').then((m) => ({ default: m.QuickCreateModal })),
)
const SmartFolderModal = lazy(() =>
  import('../features/vault/SmartFolderModal').then((m) => ({ default: m.SmartFolderModal })),
)
const CommandPalette = lazy(() =>
  import('./CommandPalette').then((m) => ({ default: m.CommandPalette })),
)
const ShortcutsModal = lazy(() =>
  import('../components/ui/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal })),
)

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
}

export function AppShell() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = parseLibraryUrlParams(searchParams)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const isLibraryRoute = location.pathname === '/' || location.pathname === '/library'

  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const captureModalOpen = useUIStore((s) => s.captureModalOpen)
  const quickCreateOpen = useUIStore((s) => s.quickCreateOpen)
  const smartFolderModalOpen = useUIStore((s) => s.smartFolderModal.open)
  const commandPaletteOpen = useUIStore((s) => s.commandPaletteOpen)
  const shortcutsOpen = useUIStore((s) => s.shortcutsOpen)
  const undoBanner = useUIStore((s) => s.undoBanner)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)

  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const toggleInspector = useUIStore((s) => s.toggleInspector)
  const toggleFloatingComposer = useUIStore((s) => s.toggleFloatingComposer)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const openQuickCreate = useUIStore((s) => s.openQuickCreate)
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const setDaemonReadonly = useUIStore((s) => s.setDaemonReadonly)
  const setAuthLocked = useUIStore((s) => s.setAuthLocked)
  const pushToast = useUIStore((s) => s.pushToast)

  const [tokenInput, setTokenInput] = useState('')
  const [unlocking, setUnlocking] = useState(false)
  const [undoing, setUndoing] = useState(false)

  const rightAgentDrawerVisible =
    inspectorTab === 'ai' &&
    ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)

  const authQuery = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: ({ signal }) => getAuthStatus(signal),
    staleTime: 60_000,
    retry: false,
  })

  useEffect(() => {
    installUndoEventBridge()
  }, [])

  useEffect(() => {
    if (!authQuery.data) return
    setDaemonReadonly(Boolean(authQuery.data.readonly_mode))
    setAuthLocked(Boolean(authQuery.data.auth_required && !authQuery.data.authenticated))
  }, [authQuery.data, setAuthLocked, setDaemonReadonly])

  useEffect(() => {
    const off = host.onHostEvent((evt) => {
      if (evt.type === 'capsule.handoff' && evt.route) {
        navigate(evt.route)
      }
    })
    return off
  }, [navigate])

  const handleUndo = useCallback(async () => {
    if (daemonReadonly) return
    const undoState = useUndoStore.getState()
    if (undoState.past.length > 0) {
      if (undoState.busy) return
      try {
        const undone = await undoState.undo()
        if (undone) {
          pushToast({ tone: 'success', title: t('undo.undidToast', { label: undone.label }) })
        }
      } catch (err) {
        pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
      }
      return
    }
    if (undoing) return

    setUndoing(true)
    try {
      const res = await undoChange(undoBanner?.changeId)
      setUndoBanner(null)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.changes })
      void qc.invalidateQueries({ queryKey: queryKeys.insights })
      pushToast({ tone: 'success', title: t('library.undoApplied', { count: res.restored_count }) })
    } catch (err) {
      if (!undoBanner && isWeftAPIError(err) && err.status === 404) {
        pushToast({ tone: 'info', title: t('library.nothingToUndo') })
      } else {
        pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
      }
    } finally {
      setUndoing(false)
    }
  }, [daemonReadonly, pushToast, qc, setUndoBanner, t, undoBanner, undoing])

  const handleRedo = useCallback(async () => {
    if (daemonReadonly) return
    const undoState = useUndoStore.getState()
    if (undoState.busy) return
    if (undoState.future.length === 0) {
      pushToast({ tone: 'info', title: t('undo.nothingToRedo') })
      return
    }
    try {
      const redone = await undoState.redo()
      if (redone) {
        pushToast({ tone: 'success', title: t('undo.redidToast', { label: redone.label }) })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }, [daemonReadonly, pushToast, t])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      if (e.altKey && !meta && !daemonReadonly && !isEditable(e.target)) {
        if (!e.shiftKey && e.code === 'KeyN') {
          e.preventDefault()
          openQuickCreate('menu')
          return
        }
        if (e.shiftKey && e.code === 'KeyT') {
          e.preventDefault()
          openQuickCreate('task')
          return
        }
        if (e.shiftKey && e.code === 'KeyP') {
          e.preventDefault()
          openQuickCreate('topic')
          return
        }
        if (e.shiftKey && e.code === 'KeyU') {
          e.preventDefault()
          openQuickCreate('url')
          return
        }
        if (e.shiftKey && e.code === 'KeyB') {
          e.preventDefault()
          openQuickCreate('project')
          return
        }
      }

      if (meta && key === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      } else if (meta && key === 'p') {
        e.preventDefault()
        setCommandPaletteOpen(true)
      } else if (meta && key === 'n') {
        e.preventDefault()
        if (!daemonReadonly) openCaptureModal('local')
      } else if (meta && key === 'b') {
        e.preventDefault()
        toggleSidebar()
      } else if (meta && (key === 'j' || e.key === '/')) {
        e.preventDefault()
        toggleFloatingComposer()
      } else if (meta && key === 'z' && e.shiftKey && !daemonReadonly && !isEditable(e.target)) {
        e.preventDefault()
        void handleRedo()
      } else if (meta && key === 'z' && !e.shiftKey && !daemonReadonly && !isEditable(e.target)) {
        e.preventDefault()
        void handleUndo()
      } else if (!meta && !e.altKey && !isEditable(e.target)) {
        if (e.key === '/') {
          e.preventDefault()
          searchInputRef.current?.focus()
        } else if (key === 'i') {
          e.preventDefault()
          toggleInspector()
        } else if (e.key === '?') {
          e.preventDefault()
          setShortcutsOpen(true)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    daemonReadonly,
    handleRedo,
    handleUndo,
    openCaptureModal,
    openQuickCreate,
    setCommandPaletteOpen,
    setShortcutsOpen,
    toggleFloatingComposer,
    toggleInspector,
    toggleSidebar,
  ])

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!tokenInput.trim() || unlocking) return
    setUnlocking(true)
    try {
      const status = await createAuthSession({ token: tokenInput.trim() })
      setSessionToken(tokenInput.trim())
      setTokenInput('')
      setAuthLocked(Boolean(status.auth_required && !status.authenticated))
      void qc.invalidateQueries({ queryKey: queryKeys.authStatus })
      pushToast({ tone: 'success', title: t('common.saved') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setUnlocking(false)
    }
  }

  return (
    <div
      data-testid="weft-shell"
      className="flex h-screen w-screen gap-2.5 overflow-hidden bg-[var(--bg-shell)] p-2.5 text-[var(--ink)]"
    >
      {/* Left Symmetrical Disappearing Sidebar & Edge-Hover Floating Drawer */}
      <LeftDrawerHost />

      {/* Center Floating macOS Stage Card */}
      <div
        data-testid="weft-center-stage"
        className="weft-stage relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[16px]"
      >
        <TopQueryBar searchInputRef={searchInputRef} />

        {/* Read-only subtle notice */}
        {daemonReadonly && (
          <div className="flex items-center justify-center gap-1.5 border-b border-[var(--line)] bg-[var(--star-bg)] px-3 py-1 text-[11px] text-[var(--star)]">
            <Lock className="h-3 w-3" />
            <span>{t('common.readonly')}</span>
          </div>
        )}

        {/* Undo Banner for AI & Batch Mutations */}
        {undoBanner && (
          <div
            data-testid="undo-banner"
            className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)]/95 px-4 py-1.5 text-xs"
          >
            <span className="truncate text-[var(--ink-2)]">{undoBanner.summary}</span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                size="xs"
                variant="secondary"
                disabled={undoing}
                onClick={() => void handleUndo()}
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t('common.undo')} ⌘Z</span>
              </Button>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => setUndoBanner(null)}
                className="rounded-[6px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        <main className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </main>

        {/* Bottom Translucent Agent Input — Strictly Mutually Exclusive with Right Agent Drawer */}
        {!rightAgentDrawerVisible && <FloatingAgentBar activeQuery={urlParams.q} />}
      </div>

      {/* Right Sidebar: Pinned 320px Floating Stage Card or Collapsed Edge Hover-Peek Glass Card */}
      <RightDrawerHost isLibraryRoute={isLibraryRoute} urlParams={urlParams} />

      {/* Lazy Modals */}
      {captureModalOpen && (
        <Suspense fallback={null}>
          <QuickCaptureModal />
        </Suspense>
      )}
      {quickCreateOpen && (
        <Suspense fallback={null}>
          <QuickCreateModal />
        </Suspense>
      )}
      {smartFolderModalOpen && (
        <Suspense fallback={null}>
          <SmartFolderModal />
        </Suspense>
      )}
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}
      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsModal />
        </Suspense>
      )}

      <AuthModal />

      {/* Auth Unlock Modal */}
      <Modal
        open={authLocked}
        onClose={() => setAuthLocked(false)}
        title={t('auth.title')}
        subtitle={t('auth.desc')}
        widthClass="max-w-sm"
      >
        <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder={t('auth.placeholder')}
            className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAuthLocked(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={unlocking}>
              {t('auth.unlock')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
