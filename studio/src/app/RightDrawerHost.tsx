import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FileText, PanelRightClose, Pin, SlidersHorizontal, Sparkles } from 'lucide-react'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { Skeleton } from '../components/ui/Skeleton'
import { Tooltip } from '../components/ui/Tooltip'
import { BuildDocumentInspector } from '../features/build/BuildDocumentInspector'
import { toggleQueryPredicate } from '../features/vault/querySyntax'
import { useI18n } from '../i18n'
import { useDocsT } from '../i18n/m18DocsCopy'
import { useShellT } from '../i18n/m18ShellCopy'
import { useUIStore, type InspectorTab } from '../state/ui'
import { EdgePeekHandle } from './EdgePeekHandle'
import { VaultOverviewPanel } from './VaultOverviewPanel'
import { buildLibraryUrl, hasRightDetailsPanel, type LibraryUrlParams } from './router'

const AssetInspector = lazy(() =>
  import('../features/vault/AssetInspector').then((m) => ({ default: m.AssetInspector })),
)
const AiDockPanel = lazy(() =>
  import('../features/ai/AiDockPanel').then((m) => ({ default: m.AiDockPanel })),
)

const HOVER_OPEN_DELAY_MS = 120
const HOVER_CLOSE_DELAY_MS = 260

interface RightDrawerHostProps {
  isLibraryRoute: boolean
  urlParams: LibraryUrlParams
}

function DrawerFallback() {
  return (
    <div aria-busy="true" className="space-y-3 p-4">
      <Skeleton shape="block" w="100%" h={140} radius={14} />
      <Skeleton shape="line" lines={3} />
    </div>
  )
}

export function RightDrawerHost({ isLibraryRoute, urlParams }: RightDrawerHostProps) {
  const { t } = useI18n()
  const st = useShellT()
  const dt = useDocsT()
  const navigate = useNavigate()
  // On /build the `details` tab is the Document panel (backlinks, YAML properties, linked assets),
  // so unlike other routes it is a first-class tab and is never swapped for the Agent tab.
  const { pathname } = useLocation()
  const isBuildRoute = pathname === '/build' || pathname.startsWith('/build/')
  const detailsIsPanel = isLibraryRoute || hasRightDetailsPanel(pathname)

  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const agentStreaming = useUIStore((s) => s.agentStreaming)

  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const setRightDrawerMode = useUIStore((s) => s.setRightDrawerMode)
  const setRightDrawerPeeking = useUIStore((s) => s.setRightDrawerPeeking)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)

  const peekRef = useRef<HTMLElement>(null)
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pointerInsideRef = useRef(false)
  const hasFocusInsideRef = useRef(false)
  const streamingRef = useRef(agentStreaming)

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const isPeekLocked = useCallback((): boolean => {
    if (hasFocusInsideRef.current || streamingRef.current) return true
    const el = peekRef.current
    if (!el) return false
    return Boolean(el.querySelector('[role="listbox"], [data-popover-open="true"]'))
  }, [])

  const scheduleOpen = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (openTimerRef.current !== null) return
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null
      if (!detailsIsPanel && useUIStore.getState().inspectorTab === 'details') {
        setInspectorTab('ai')
      }
      setRightDrawerPeeking(true)
    }, HOVER_OPEN_DELAY_MS)
  }, [detailsIsPanel, setInspectorTab, setRightDrawerPeeking])

  const scheduleClose = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (isPeekLocked()) return
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      if (!pointerInsideRef.current && !isPeekLocked()) {
        setRightDrawerPeeking(false)
      }
    }, HOVER_CLOSE_DELAY_MS)
  }, [isPeekLocked, setRightDrawerPeeking])

  useEffect(() => {
    const wasStreaming = streamingRef.current
    streamingRef.current = agentStreaming
    if (wasStreaming && !agentStreaming && rightDrawerPeeking && !pointerInsideRef.current && !isPeekLocked()) {
      scheduleClose()
    }
  }, [agentStreaming, isPeekLocked, rightDrawerPeeking, scheduleClose])

  useEffect(() => clearTimers, [clearTimers])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.altKey ||
        event.shiftKey ||
        event.key !== '.' ||
        !(event.metaKey || event.ctrlKey)
      ) {
        return
      }
      event.preventDefault()
      const state = useUIStore.getState()
      if (!detailsIsPanel && state.inspectorTab === 'details') {
        state.setInspectorTab('ai')
        state.setRightDrawerMode('pinned')
      } else {
        state.toggleInspector()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailsIsPanel])

  const tabOptions = useMemo(
    () =>
      [
        {
          value: 'details' as InspectorTab,
          label: isBuildRoute ? dt('drawerDocumentTab') : t('inspector.details'),
          icon: isBuildRoute ? <FileText className="h-3 w-3" /> : <SlidersHorizontal className="h-3 w-3" />,
          testId: 'inspector-tab-details',
        },
        {
          value: 'ai' as InspectorTab,
          label: (
            <span className="inline-flex items-center gap-1">
              <span>{t('inspector.ai')}</span>
              {agentStreaming && (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)] animate-pulse" />
              )}
            </span>
          ),
          icon: <Sparkles className="h-3 w-3" />,
          testId: 'inspector-tab-ai',
        },
      ] as const,
    [agentStreaming, dt, isBuildRoute, t],
  )

  const handleFilterByTag = (tag: string) =>
    navigate(
      buildLibraryUrl({
        ...urlParams,
        q: toggleQueryPredicate(urlParams.q ?? '', 'tag', tag),
      }),
    )

  const handleFilterByColor = (hex: string) =>
    navigate(
      buildLibraryUrl({
        ...urlParams,
        q: toggleQueryPredicate(urlParams.q ?? '', 'color', hex),
      }),
    )

  const isPinned = rightDrawerMode === 'pinned' && inspectorOpen
  const showPinnedRail = isPinned && (detailsIsPanel || inspectorTab === 'ai')

  const renderDrawerBody = () => (
    <div className="min-h-0 flex-1 overflow-hidden">
      {inspectorTab === 'details' ? (
        isBuildRoute ? (
          <BuildDocumentInspector />
        ) : selectedAssetId ? (
          <Suspense fallback={<DrawerFallback />}>
            <AssetInspector
              assetId={selectedAssetId}
              readOnly={daemonReadonly}
              onOpenLightbox={(asset) =>
                navigate(buildLibraryUrl({ ...urlParams, asset: asset.id }))
              }
              onFilterByTag={handleFilterByTag}
              onFilterByColor={handleFilterByColor}
              onDeleted={(id) => {
                if (selectedAssetId === id) setSelectedAssetId(null)
              }}
            />
          </Suspense>
        ) : (
          <VaultOverviewPanel
            onFilterByTag={handleFilterByTag}
            onFilterByColor={handleFilterByColor}
          />
        )
      ) : (
        <Suspense fallback={<DrawerFallback />}>
          <AiDockPanel activeQuery={urlParams.q} selectedAssetId={selectedAssetId} />
        </Suspense>
      )}
    </div>
  )

  const renderHeader = (mode: 'pinned' | 'peek') => (
    <div className="flex h-[48px] shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-2.5">
      <SegmentedPill
        value={inspectorTab}
        onChange={setInspectorTab}
        options={tabOptions}
        size="xs"
        ariaLabel={t('inspector.details')}
      />

      <Tooltip
        label={t(mode === 'peek' ? 'drawer.pin' : 'drawer.collapseToEdge')}
        keys={['⌘', '.']}
        side="left"
      >
        <button
          type="button"
          data-testid={mode === 'peek' ? 'right-drawer-pin-btn' : 'right-drawer-collapse-btn'}
          aria-label={t(mode === 'peek' ? 'drawer.pin' : 'drawer.collapseToEdge')}
          onClick={() => {
            clearTimers()
            pointerInsideRef.current = false
            hasFocusInsideRef.current = false
            setRightDrawerMode(mode === 'peek' ? 'pinned' : 'collapsed')
          }}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          {mode === 'peek' ? <Pin size={14} /> : <PanelRightClose size={14} />}
        </button>
      </Tooltip>
    </div>
  )

  if (showPinnedRail) {
    return (
      <aside
        data-testid="right-inspector"
        className="weft-stage flex h-full w-[320px] shrink-0 flex-col overflow-hidden rounded-[var(--radius-stage,16px)]"
      >
        {renderHeader('pinned')}
        {renderDrawerBody()}
      </aside>
    )
  }

  return (
    <>
      <EdgePeekHandle
        side="right"
        peeking={rightDrawerPeeking}
        zoneTestId="right-edge-zone"
        handleTestId="right-edge-handle"
        ariaLabel={t('drawer.edgeHandleLabel')}
        tooltipLabel={st('rightEdgeTooltip')}
        tooltipKeys={['⌘', '.']}
        statusDot={{ testId: 'right-edge-status-dot', streaming: agentStreaming }}
        onZoneEnter={() => {
          pointerInsideRef.current = true
          scheduleOpen()
        }}
        onZoneLeave={() => {
          pointerInsideRef.current = false
          scheduleClose()
        }}
        onOpen={() => {
          clearTimers()
          if (!detailsIsPanel && inspectorTab === 'details') {
            setInspectorTab('ai')
          }
          setRightDrawerPeeking(true)
        }}
      />

      {rightDrawerPeeking && (
        <aside
          ref={peekRef}
          data-testid="right-inspector-peek"
          onMouseEnter={() => {
            pointerInsideRef.current = true
            if (closeTimerRef.current !== null) {
              clearTimeout(closeTimerRef.current)
              closeTimerRef.current = null
            }
          }}
          onMouseLeave={() => {
            pointerInsideRef.current = false
            scheduleClose()
          }}
          onFocusCapture={() => {
            hasFocusInsideRef.current = true
            if (closeTimerRef.current !== null) {
              clearTimeout(closeTimerRef.current)
              closeTimerRef.current = null
            }
          }}
          onBlurCapture={(e) => {
            const next = e.relatedTarget as Node | null
            const stillInside = Boolean(next && peekRef.current?.contains(next))
            hasFocusInsideRef.current = stillInside
            if (!stillInside && !pointerInsideRef.current) {
              scheduleClose()
            }
          }}
          className="bg-[var(--bg-surface)] border border-[var(--line-strong)] shadow-[var(--shadow-float)] fixed top-[62px] bottom-2.5 right-2.5 z-40 flex w-[360px] flex-col overflow-hidden rounded-[18px] transition-transform duration-[var(--dur-drawer)] ease-[var(--ease-spring)]"
        >
          {renderHeader('peek')}
          {renderDrawerBody()}
        </aside>
      )}
    </>
  )
}
