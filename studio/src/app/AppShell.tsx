import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Lock, RotateCcw, Sparkles, SlidersHorizontal, X } from 'lucide-react'
import { createAuthSession, getAuthStatus } from '../api/endpoints/auth'
import { undoChange } from '../api/endpoints/changes'
import { isWeftAPIError, setSessionToken } from '../api/client'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { host } from '../host'
import { useI18n } from '../i18n'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { toggleQueryPredicate } from '../features/vault/querySyntax'
import { LeftRail } from './LeftRail'
import { TopQueryBar } from './TopQueryBar'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'

const AssetInspector = lazy(() =>
  import('../features/vault/AssetInspector').then((m) => ({ default: m.AssetInspector })),
)

const QuickCaptureModal = lazy(() =>
  import('../features/vault/QuickCaptureModal').then((m) => ({ default: m.QuickCaptureModal })),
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
const AiDockPanel = lazy(() =>
  import('../features/ai/AiDockPanel').then((m) => ({ default: m.AiDockPanel })),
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

  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const captureModalOpen = useUIStore((s) => s.captureModalOpen)
  const smartFolderModalOpen = useUIStore((s) => s.smartFolderModal.open)
  const commandPaletteOpen = useUIStore((s) => s.commandPaletteOpen)
  const shortcutsOpen = useUIStore((s) => s.shortcutsOpen)
  const undoBanner = useUIStore((s) => s.undoBanner)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)

  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const toggleInspector = useUIStore((s) => s.toggleInspector)
  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const openAiDock = useUIStore((s) => s.openAiDock)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const setShortcutsOpen = useUIStore((s) => s.setShortcutsOpen)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const setDaemonReadonly = useUIStore((s) => s.setDaemonReadonly)
  const setAuthLocked = useUIStore((s) => s.setAuthLocked)
  const pushToast = useUIStore((s) => s.pushToast)

  const [tokenInput, setTokenInput] = useState('')
  const [unlocking, setUnlocking] = useState(false)
  const [undoing, setUndoing] = useState(false)

  const authQuery = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: ({ signal }) => getAuthStatus(signal),
    staleTime: 60_000,
    retry: false,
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

  const handleUndo = useCallback(async () => {
    if (daemonReadonly || undoing) return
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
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
      } else if (meta && key === 'j') {
        e.preventDefault()
        openAiDock()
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
    handleUndo,
    openAiDock,
    openCaptureModal,
    setCommandPaletteOpen,
    setShortcutsOpen,
    toggleInspector,
    toggleSidebar,
    undoBanner,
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
      className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink)]"
    >
      {/* Left Flush Rail (228px) */}
      {!sidebarCollapsed && <LeftRail />}

      {/* Center Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <TopQueryBar searchInputRef={searchInputRef} />

        {/* Read-only subtle notice */}
        {daemonReadonly && (
          <div className="flex items-center justify-center gap-1.5 border-b border-[var(--line)] bg-[var(--star-bg)] px-3 py-1 text-[11px] text-[var(--star)]">
            <Lock className="h-3 w-3" />
            <span>{t('common.readonly')}</span>
          </div>
        )}

        {/* SOOTY Undo Banner for AI & Batch Mutations */}
        {undoBanner && (
          <div
            data-testid="undo-banner"
            className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-4 py-1.5 text-xs"
          >
            <span className="truncate text-[var(--ink-2)]">{undoBanner.summary}</span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="xs" variant="secondary" disabled={undoing} onClick={() => void handleUndo()}>
                <RotateCcw className="h-3 w-3" />
                <span>{t('common.undo')} ⌘Z</span>
              </Button>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => setUndoBanner(null)}
                className="rounded-[4px] p-1 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        <main className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </main>
      </div>

      {/* Collapsible Flush Right Inspector (296px, Details on Library / AI dock anywhere — zero floating orbs!) */}
      {inspectorOpen && (isLibraryRoute || inspectorTab === 'ai') && (
        <aside
          data-testid="right-inspector"
          className="flex h-full w-[296px] shrink-0 flex-col border-l border-[var(--line)] bg-[var(--bg-rail)]"
        >
          <div className="flex h-[44px] shrink-0 items-center justify-between border-b border-[var(--line)] px-2">
            <div className="grid w-full grid-cols-2 gap-1 rounded-[5px] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
              <button
                type="button"
                data-testid="inspector-tab-details"
                onClick={() => setInspectorTab('details')}
                className={`inline-flex items-center justify-center gap-1 rounded-[4px] py-1 font-medium transition-colors cursor-pointer ${
                  inspectorTab === 'details'
                    ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-2xs'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>{t('inspector.details')}</span>
              </button>
              <button
                type="button"
                data-testid="inspector-tab-ai"
                onClick={() => setInspectorTab('ai')}
                className={`inline-flex items-center justify-center gap-1 rounded-[4px] py-1 font-medium transition-colors cursor-pointer ${
                  inspectorTab === 'ai'
                    ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-2xs'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                <span>{t('inspector.ai')}</span>
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {inspectorTab === 'details' ? (
              selectedAssetId ? (
                <Suspense
                  fallback={
                    <div className="p-4 text-xs text-[var(--ink-3)]">{t('common.loading')}</div>
                  }
                >
                  <AssetInspector
                    assetId={selectedAssetId}
                    readOnly={daemonReadonly}
                    onOpenLightbox={(asset) =>
                      navigate(buildLibraryUrl({ ...urlParams, asset: asset.id }))
                    }
                    onFilterByTag={(tag) =>
                      navigate(
                        buildLibraryUrl({
                          ...urlParams,
                          q: toggleQueryPredicate(urlParams.q ?? '', 'tag', tag),
                        }),
                      )
                    }
                    onFilterByColor={(hex) =>
                      navigate(
                        buildLibraryUrl({
                          ...urlParams,
                          q: toggleQueryPredicate(urlParams.q ?? '', 'color', hex),
                        }),
                      )
                    }
                    onDeleted={(id) => {
                      if (selectedAssetId === id) setSelectedAssetId(null)
                    }}
                  />
                </Suspense>
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs leading-relaxed text-[var(--ink-3)]">
                  {t('inspector.empty')}
                </div>
              )
            ) : (
              <Suspense
                fallback={
                  <div className="p-4 text-xs text-[var(--ink-3)]">{t('common.loading')}</div>
                }
              >
                <AiDockPanel activeQuery={urlParams.q} selectedAssetId={selectedAssetId} />
              </Suspense>
            )}
          </div>
        </aside>
      )}

      {/* Lazy Modals */}
      {captureModalOpen && (
        <Suspense fallback={null}>
          <QuickCaptureModal />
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
