import {EvalSurface} from '../features/ai/EvalDrawer'
import { usePreviewPainter } from '../formats/previewPainter'
import { lazy, Suspense, useCallback, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { RotateCcw, X } from 'lucide-react'
import { getAuthStatus } from '../api/endpoints/auth'
import { Button } from '../components/ui/Button'
import { useDockStack } from '../components/ui/useDockStack'
import { AgentDraftProvider } from '../features/ai/AgentDraftProvider'
import { host } from '../host'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useAudioPlayerStore } from '../state/audioPlayerStore'
import { useUIStore } from '../state/ui'
import { AgentLost } from './AgentLost'
import { AuthUnlockModal } from './AuthUnlockModal'
import { ErrorBoundary } from './ErrorBoundary'
import { InspectorProvider } from './InspectorSelection'
import { LeftDrawerHost } from './LeftDrawerHost'
import { TrashQuestions } from '../features/vault/trash/TrashQuestions'
import { MobileShellChrome } from './MobileShellChrome'
import { RightDrawerHost } from './RightDrawerHost'
import { PhonePlace } from './PhonePlace'
import { SkipLink } from './SkipLink'
import { TopQueryBar } from './TopQueryBar'
import {
  formatShortcutCombo,
  syncDocumentPlatformAttributes,
  usePlatformInfo,
} from './platform'
import { hasRightDetailsPanel, parseLibraryUrlParams } from './router'
import { useGlobalUndoRedo } from './useGlobalUndoRedo'
import { useIsMobile } from './useIsMobile'
import './desktopChrome.css'
import './studioMotion.css'
import './touchTargets.css'

const AudioRuntime = lazy(() => import('./AudioRuntime').then((m) => ({ default: m.AudioRuntime })))
const AssetComparisonDialog = lazy(() =>
  import('../features/ai/AssetComparisonDialog').then(m => ({ default: m.AssetComparisonDialog })),
)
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
const AgentLayer = lazy(() =>
  import('../features/ai/layer/AgentLayer').then((m) => ({ default: m.AgentLayer })),
)
const CompanionPairingListener = lazy(() =>
  import('../features/sync/CompanionPairingModal').then((m) => ({
    default: m.CompanionPairingListener,
  })),
)

export function AppShell() {
  return <AgentDraftProvider><InspectorProvider><StudioShell /></InspectorProvider></AgentDraftProvider>
}

function StudioShell() {
  usePreviewPainter()
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const urlParams = parseLibraryUrlParams(searchParams)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const isLibraryRoute = location.pathname === '/' || location.pathname === '/library'
  // The player lies over the whole window, and its keys are where the Agent's field floats.
  const playerOpen = useAudioPlayerStore((s) => s.sheetOpen && s.queue.length > 0)

  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const zenMode = useUIStore((s) => s.zenMode)
  const comparisonChoices = useUIStore(s => s.comparisonChoices)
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
    (inspectorTab === 'ai' || !hasRightDetailsPanel(location.pathname)) &&
    ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)

  const authQuery = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: ({ signal }) => getAuthStatus(signal),
    staleTime: 60_000,
    retry: false,
  })

  const platform = usePlatformInfo()
  const isMobile = useIsMobile()
  const dockStack = useDockStack({
    stageRef,
    floatingAgentVisible: !isMobile && !rightAgentDrawerVisible && !zenMode && !playerOpen,
  })
  const { handleUndo, undoing } = useGlobalUndoRedo({
    daemonReadonly,
    searchInputRef,
    openQuickCreate,
    openSettings: useCallback(() => navigate('/settings'), [navigate]),
  })

  useEffect(() => {
    if (!authQuery.data) return
    setDaemonReadonly(Boolean(authQuery.data.readonly_mode))
    setAuthLocked(Boolean(authQuery.data.auth_required && !authQuery.data.authenticated))
  }, [authQuery.data, setAuthLocked, setDaemonReadonly])

  useEffect(() => {
    syncDocumentPlatformAttributes(platform)
  }, [platform])

  useEffect(() => {
    const off = host.onHostEvent((evt) => {
      if (evt.type === 'capsule.handoff' && evt.route) {
        navigate(evt.route)
      }
    })
    return off
  }, [navigate])

  const shellClass = isMobile
    ? 'flex h-dvh w-screen overflow-hidden bg-[var(--bg-canvas)] pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] text-[var(--ink)]'
    : 'flex h-screen w-screen gap-0 overflow-hidden bg-[var(--bg-shell)] p-0 text-[var(--ink)]'
  const rightDrawer = <RightDrawerHost isLibraryRoute={isLibraryRoute} urlParams={urlParams} />

  return (
    <div data-testid="weft-shell" data-weft-shell="" className={shellClass}>
      <EvalSurface/>
      {!isMobile && !zenMode && <SkipLink />}
      {platform.isDesktop && !isMobile && !zenMode && (
        <div
          aria-hidden="true"
          data-testid="desktop-top-drag-strip"
          className="weft-desktop-top-drag weft-titlebar-drag"
        />
      )}
      {!isMobile && !zenMode && <LeftDrawerHost />}

      <div
        ref={stageRef}
        data-testid="weft-center-stage"
        data-agent-bar={dockStack.agentBar.visible || undefined}
        data-mini-player={dockStack.miniPlayer.visible || undefined}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]"
      >
        {!zenMode && <TopQueryBar searchInputRef={searchInputRef} />}
        {!zenMode && <PhonePlace />}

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
                <span>
                  {t('common.undo')} {formatShortcutCombo(['mod', 'Z'], platform.platform)}
                </span>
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

        <main id="content" tabIndex={-1} className="relative min-h-0 flex-1 overflow-hidden outline-none">
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>

        {dockStack.agentBar.visible && <div aria-hidden="true" data-testid="stage-foot" className="weft-stage-foot" />}
        <Suspense fallback={null}>
          <AudioRuntime
            liftForAgentBar={dockStack.miniPlayer.liftForAgentBar}
            anchorLeft={location.pathname.startsWith('/tasks')}
          />
        </Suspense>
      </div>

      {!isMobile && !zenMode && rightDrawer}
      {isMobile && !zenMode && inspectorOpen && rightDrawerMode === 'pinned' && (
        <div
          data-testid="mobile-right-drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRightDrawerMode('collapsed')
          }}
          className="fixed inset-0 z-[var(--z-mobile-drawer)] flex justify-end bg-[var(--scrim)] pb-[env(safe-area-inset-bottom)] pl-3 pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]"
        >
          <div className="h-full w-full max-w-[94vw] overflow-hidden rounded-l-2xl bg-[var(--bg-canvas)] shadow-[var(--shadow-float)]">
            {rightDrawer}
          </div>
        </div>
      )}

      {isMobile && <MobileShellChrome />}

      {!zenMode && !rightAgentDrawerVisible && !playerOpen && (
        <ErrorBoundary fallback={(again) => <AgentLost onAgain={again} />}>
          <Suspense fallback={null}>
            <AgentLayer activeQuery={urlParams.q} stageRef={stageRef} />
          </Suspense>
        </ErrorBoundary>
      )}

      {comparisonChoices && <Suspense fallback={null}>
        <AssetComparisonDialog initial={comparisonChoices} />
      </Suspense>}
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

      <TrashQuestions />
      <AuthUnlockModal />
      <Suspense fallback={null}>
        <CompanionPairingListener />
      </Suspense>
    </div>
  )
}
