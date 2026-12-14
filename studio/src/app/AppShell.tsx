import { lazy, Suspense, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { RotateCcw, X } from 'lucide-react'
import { getAuthStatus } from '../api/endpoints/auth'
import { Button } from '../components/ui/Button'
import { useDockStack } from '../components/ui/useDockStack'
import { AuthModal } from '../features/auth/AuthModal'
import { host } from '../host'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { AuthUnlockModal } from './AuthUnlockModal'
import { LeftDrawerHost } from './LeftDrawerHost'
import { MobileShellChrome } from './MobileShellChrome'
import { RightDrawerHost } from './RightDrawerHost'
import { TopQueryBar } from './TopQueryBar'
import { parseLibraryUrlParams } from './router'
import { useGlobalUndoRedo } from './useGlobalUndoRedo'
import { useIsMobile } from './useIsMobile'

const AudioRuntime = lazy(() => import('./AudioRuntime').then((m) => ({ default: m.AudioRuntime })))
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
const FloatingAgentBar = lazy(() =>
  import('../features/ai/FloatingAgentBar').then((m) => ({ default: m.FloatingAgentBar })),
)

export function AppShell() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = parseLibraryUrlParams(searchParams)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const isLibraryRoute = location.pathname === '/' || location.pathname === '/library'

  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const zenMode = useUIStore((s) => s.zenMode)
  const captureModalOpen = useUIStore((s) => s.captureModalOpen)
  const quickCreateOpen = useUIStore((s) => s.quickCreateOpen)
  const smartFolderModalOpen = useUIStore((s) => s.smartFolderModal.open)
  const commandPaletteOpen = useUIStore((s) => s.commandPaletteOpen)
  const shortcutsOpen = useUIStore((s) => s.shortcutsOpen)
  const undoBanner = useUIStore((s) => s.undoBanner)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const openQuickCreate = useUIStore((s) => s.openQuickCreate)
  const setRightDrawerMode = useUIStore((s) => s.setRightDrawerMode)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const setDaemonReadonly = useUIStore((s) => s.setDaemonReadonly)
  const setAuthLocked = useUIStore((s) => s.setAuthLocked)

  const rightAgentDrawerVisible =
    inspectorTab === 'ai' &&
    ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)

  const authQuery = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: ({ signal }) => getAuthStatus(signal),
    staleTime: 60_000,
    retry: false,
  })

  const isMobile = useIsMobile()
  const dockStack = useDockStack({
    stageRef,
    floatingAgentVisible: !isMobile && !rightAgentDrawerVisible && !zenMode,
  })
  const { handleUndo, undoing } = useGlobalUndoRedo({
    daemonReadonly,
    searchInputRef,
    openQuickCreate,
  })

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

  const shellClass = isMobile
    ? 'flex h-dvh w-screen overflow-hidden bg-[var(--bg-shell)] pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))] pt-[env(safe-area-inset-top)] text-[var(--ink)]'
    : 'flex h-screen w-screen gap-2.5 overflow-hidden bg-[var(--bg-shell)] p-2.5 text-[var(--ink)]'
  const rightDrawer = <RightDrawerHost isLibraryRoute={isLibraryRoute} urlParams={urlParams} />

  return (
    <div data-testid="weft-shell" className={shellClass}>
      {!isMobile && !zenMode && <LeftDrawerHost />}

      <div
        ref={stageRef}
        data-testid="weft-center-stage"
        className="weft-stage relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--radius-stage,16px)]"
      >
        {!zenMode && <TopQueryBar searchInputRef={searchInputRef} />}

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

        {dockStack.agentBar.visible && (
          <Suspense fallback={null}>
            <FloatingAgentBar activeQuery={urlParams.q} />
          </Suspense>
        )}
        <Suspense fallback={null}>
          <AudioRuntime
            liftForAgentBar={dockStack.miniPlayer.liftForAgentBar}
            anchorLeft={location.pathname.startsWith('/tasks')}
          />
        </Suspense>
      </div>

      {!isMobile && !zenMode && rightDrawer}
      {isMobile && rightAgentDrawerVisible && (
        <div
          data-testid="mobile-right-drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRightDrawerMode('collapsed')
          }}
          className="fixed inset-0 z-[70] flex justify-end bg-black/35 py-[env(safe-area-inset-top)] pr-1"
        >
          {rightDrawer}
        </div>
      )}

      {isMobile && <MobileShellChrome />}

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
      <AuthUnlockModal />
    </div>
  )
}
