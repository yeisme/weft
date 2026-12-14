import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Columns2, FileText, Minimize2, PanelRightClose, Pin, SlidersHorizontal, Sparkles } from 'lucide-react'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { Skeleton } from '../components/ui/Skeleton'
import { Tooltip } from '../components/ui/Tooltip'
import { BuildDocumentInspector } from '../features/build/BuildDocumentInspector'
import { toggleQueryPredicate } from '../features/vault/querySyntax'
import { useI18n } from '../i18n'
import { useDocsT } from '../i18n/m18DocsCopy'
import { useShellT } from '../i18n/m18ShellCopy'
import {
  getMaxRightDrawerWidth,
  RIGHT_DRAWER_WIDTH_DEFAULT,
  RIGHT_DRAWER_WIDTH_MIN,
  startRightDrawerDragResize,
  useUIStore,
  type InspectorTab,
} from '../state/ui'
import { EdgePeekHandle } from './EdgePeekHandle'
import { VaultOverviewPanel } from './VaultOverviewPanel'
import { buildLibraryUrl, hasRightDetailsPanel, type LibraryUrlParams } from './router'
import { useIsMobile } from './useIsMobile'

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
  const { locale, t } = useI18n()
  const st = useShellT()
  const dt = useDocsT()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  // On /build the `details` tab is the Document panel (backlinks, YAML properties, linked assets),
  // so unlike other routes it is a first-class tab and is never swapped for the Agent tab.
  const { pathname } = useLocation()
  const isBuildRoute = pathname === '/build' || pathname.startsWith('/build/')
  const detailsIsPanel = isLibraryRoute || hasRightDetailsPanel(pathname)

  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const rightDrawerWidth = useUIStore((s) => s.rightDrawerWidth)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const agentStreaming = useUIStore((s) => s.agentStreaming)
  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const setRightDrawerMode = useUIStore((s) => s.setRightDrawerMode)
  const setRightDrawerPeeking = useUIStore((s) => s.setRightDrawerPeeking)
  const setRightDrawerWidth = useUIStore((s) => s.setRightDrawerWidth)
  const toggleWideAgentDrawer = useUIStore((s) => s.toggleWideAgentDrawer)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)

  const [resizing, setResizing] = useState(false)
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1440))
  const peekRef = useRef<HTMLElement>(null)
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const pointerInsideRef = useRef(false)
  const hasFocusInsideRef = useRef(false)
  const streamingRef = useRef(agentStreaming)

  const clearTimer = (ref: React.MutableRefObject<ReturnType<typeof setTimeout> | null>) => {
    if (ref.current !== null) {
      clearTimeout(ref.current)
      ref.current = null
    }
  }
  const clearTimers = useCallback(() => {
    clearTimer(openTimerRef)
    clearTimer(closeTimerRef)
  }, [])

  const isPeekLocked = useCallback((): boolean => {
    if (hasFocusInsideRef.current || streamingRef.current) return true
    if (typeof document !== 'undefined' && document.querySelector('[data-testid="agent-mention-popover"], [data-testid="prompt-library-popover"], [data-testid="weft-icon-picker-popover"]')) return true
    return Boolean(peekRef.current?.querySelector('[role="listbox"], [data-popover-open="true"]'))
  }, [])

  const scheduleOpen = useCallback(() => {
    clearTimer(closeTimerRef)
    if (openTimerRef.current !== null) return
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null
      if (!detailsIsPanel && useUIStore.getState().inspectorTab === 'details') setInspectorTab('ai')
      setRightDrawerPeeking(true)
    }, HOVER_OPEN_DELAY_MS)
  }, [detailsIsPanel, setInspectorTab, setRightDrawerPeeking])

  const scheduleClose = useCallback(() => {
    clearTimer(openTimerRef)
    if (isPeekLocked()) return
    clearTimer(closeTimerRef)
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      if (!pointerInsideRef.current && !isPeekLocked()) setRightDrawerPeeking(false)
    }, HOVER_CLOSE_DELAY_MS)
  }, [isPeekLocked, setRightDrawerPeeking])

  useEffect(() => {
    const wasStreaming = streamingRef.current
    streamingRef.current = agentStreaming
    if (wasStreaming && !agentStreaming && rightDrawerPeeking && !pointerInsideRef.current && !isPeekLocked()) scheduleClose()
  }, [agentStreaming, isPeekLocked, rightDrawerPeeking, scheduleClose])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      clearTimers()
      dragCleanupRef.current?.()
    }
  }, [clearTimers])

  const maxAllowedWidth = getMaxRightDrawerWidth(viewportWidth)
  const effectiveWidth = Math.min(maxAllowedWidth, Math.max(RIGHT_DRAWER_WIDTH_MIN, rightDrawerWidth))
  const isWide = effectiveWidth >= 480

  const handleResizerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isMobile) return
    e.preventDefault()
    dragCleanupRef.current?.()
    setResizing(true)
    dragCleanupRef.current = startRightDrawerDragResize(
      e.clientX,
      effectiveWidth,
      setRightDrawerWidth,
      () => {
        setResizing(false)
        dragCleanupRef.current = null
      },
    )
  }

  const renderResizer = () =>
    isMobile ? null : (
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={locale === 'zh-CN' ? '拖拽调整右侧栏宽度' : 'Resize right drawer'}
        aria-valuenow={effectiveWidth}
        aria-valuemin={RIGHT_DRAWER_WIDTH_MIN}
        aria-valuemax={maxAllowedWidth}
        data-testid="right-drawer-resizer"
        onPointerDown={handleResizerPointerDown}
        onDoubleClick={() => setRightDrawerWidth(RIGHT_DRAWER_WIDTH_DEFAULT)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault()
            setRightDrawerWidth(Math.min(maxAllowedWidth, effectiveWidth + 24))
          } else if (e.key === 'ArrowRight') {
            e.preventDefault()
            setRightDrawerWidth(Math.max(RIGHT_DRAWER_WIDTH_MIN, effectiveWidth - 24))
          }
        }}
        className="absolute inset-y-0 left-0 z-10 w-[6px] cursor-col-resize select-none touch-none transition-colors hover:bg-[var(--signal)]/25 focus-visible:bg-[var(--signal)]/30"
      />
    )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.shiftKey || e.key !== '.' || !(e.metaKey || e.ctrlKey)) return
      e.preventDefault()
      const s = useUIStore.getState()
      if (!detailsIsPanel && s.inspectorTab === 'details') {
        s.setInspectorTab('ai')
        s.setRightDrawerMode('pinned')
      } else s.toggleInspector()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailsIsPanel])

  const tabOptions = useMemo(
    () => [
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
            {agentStreaming && <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)] animate-pulse" />}
          </span>
        ),
        icon: <Sparkles className="h-3 w-3" />,
        testId: 'inspector-tab-ai',
      },
    ],
    [agentStreaming, dt, isBuildRoute, t],
  )

  const handleFilterField = (field: 'tag' | 'color', val: string) =>
    navigate(buildLibraryUrl({ ...urlParams, q: toggleQueryPredicate(urlParams.q ?? '', field, val) }))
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
              onOpenLightbox={(asset) => navigate(buildLibraryUrl({ ...urlParams, asset: asset.id }))}
              onFilterByTag={(tag) => handleFilterField('tag', tag)}
              onFilterByColor={(hex) => handleFilterField('color', hex)}
              onDeleted={(id) => selectedAssetId === id && setSelectedAssetId(null)}
            />
          </Suspense>
        ) : (
          <VaultOverviewPanel onFilterByTag={(tag) => handleFilterField('tag', tag)} onFilterByColor={(hex) => handleFilterField('color', hex)} />
        )
      ) : (
        <Suspense fallback={<DrawerFallback />}>
          <AiDockPanel activeQuery={urlParams.q} selectedAssetId={selectedAssetId} />
        </Suspense>
      )}
    </div>
  )

  const wideLabel = isWide
    ? locale === 'zh-CN' ? '恢复默认宽度 (360px)' : 'Default width (360px)'
    : locale === 'zh-CN' ? '宽屏模式 (560px)' : 'Wide drawer (560px)'

  const renderHeader = (mode: 'pinned' | 'peek') => (
    <div className="flex h-[48px] shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-2.5">
      <SegmentedPill value={inspectorTab} onChange={setInspectorTab} options={tabOptions} size="xs" ariaLabel={t('inspector.details')} />
      <div className="flex shrink-0 items-center gap-0.5">
        {!isMobile && (
          <Tooltip label={wideLabel} side="bottom">
            <button
              type="button"
              data-testid="right-drawer-wide-toggle"
              aria-label={wideLabel}
              aria-pressed={isWide}
              onClick={toggleWideAgentDrawer}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control-sm,8px)] transition-colors cursor-pointer ${
                isWide ? 'bg-[var(--bg-active)] text-[var(--ink)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              {isWide ? <Minimize2 size={14} /> : <Columns2 size={14} />}
            </button>
          </Tooltip>
        )}
        <Tooltip label={t(mode === 'peek' ? 'drawer.pin' : 'drawer.collapseToEdge')} keys={['⌘', '.']} side="left">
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
    </div>
  )

  const drawerWidthStyle = isMobile ? undefined : { width: `${effectiveWidth}px` }

  if (showPinnedRail) {
    return (
      <aside
        data-testid="right-inspector"
        data-resizing={resizing ? 'true' : undefined}
        style={drawerWidthStyle}
        className={`weft-stage relative flex h-full shrink-0 flex-col overflow-hidden rounded-[var(--radius-stage,16px)] ${
          isMobile ? 'w-full' : ''
        } ${resizing ? 'transition-none' : 'transition-[width] duration-[var(--dur-micro)] ease-[var(--ease-spring)]'}`}
      >
        {renderResizer()}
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
          data-resizing={resizing ? 'true' : undefined}
          style={drawerWidthStyle}
          onMouseEnter={() => {
            pointerInsideRef.current = true
            clearTimer(closeTimerRef)
          }}
          onMouseLeave={() => {
            pointerInsideRef.current = false
            scheduleClose()
          }}
          onFocusCapture={() => {
            hasFocusInsideRef.current = true
            clearTimer(closeTimerRef)
          }}
          onBlurCapture={(e) => {
            const next = e.relatedTarget as Node | null
            const stillInside = Boolean(next && peekRef.current?.contains(next))
            hasFocusInsideRef.current = stillInside
            if (!stillInside && !pointerInsideRef.current) scheduleClose()
          }}
          className={`bg-[var(--bg-surface)] border border-[var(--line-strong)] shadow-[var(--shadow-float)] fixed top-[62px] bottom-2.5 right-2.5 z-40 flex flex-col overflow-hidden rounded-[18px] ${
            isMobile ? 'left-2.5' : ''
          } ${resizing ? 'transition-none' : 'transition-[transform,width] duration-[var(--dur-drawer)] ease-[var(--ease-spring)]'}`}
        >
          {renderResizer()}
          {renderHeader('peek')}
          {renderDrawerBody()}
        </aside>
      )}
    </>
  )
}
