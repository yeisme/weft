import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FileText, PanelRightClose, SlidersHorizontal, MessageSquareText } from 'lucide-react'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { Skeleton } from '../components/ui/Skeleton'
import { Tooltip } from '../components/ui/Tooltip'
import { BuildDocumentInspector } from '../features/build/BuildDocumentInspector'
import { toggleQueryPredicate } from '../features/vault/querySyntax'
import { useI18n } from '../i18n'
import { useDocsT } from '../i18n/m18DocsCopy'
import {
  getMaxRightDrawerWidth,
  isRightDrawerOverlay,
  RIGHT_DRAWER_WIDTH_DEFAULT,
  RIGHT_DRAWER_WIDTH_MIN,
  startRightDrawerDragResize,
  useUIStore,
  type InspectorTab,
} from '../state/ui'
import { ErrorBoundary } from './ErrorBoundary'
import { AgentLockButton, AgentSelectionBar, InspectorOutlet, useInspectorHost } from './InspectorSelection'
import { PlacePanel } from '../features/vault/place/PlacePanel'
import { SelectionPanel } from '../features/vault/place/SelectionPanel'
import { formatShortcutKeys, usePlatformInfo } from './platform'
import { buildLibraryUrl, canOpenRightDetails, hasRightDetailsPanel, type LibraryUrlParams } from './router'
import { useIsMobile } from './useIsMobile'

const AssetInspector = lazy(() =>
  import('../features/vault/AssetInspector').then((m) => ({ default: m.AssetInspector })),
)
const AiDockPanel = lazy(() =>
  import('../features/ai/AiDockPanel').then((m) => ({ default: m.AiDockPanel })),
)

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
  const dt = useDocsT()
  const navigate = useNavigate()
  const platform = usePlatformInfo()
  const isMobile = useIsMobile()
  const drawerShortcutKeys = useMemo(
    () => formatShortcutKeys(['mod', '.'], platform.platform),
    [platform.platform],
  )
  // On /build the `details` tab is the Document panel (backlinks, YAML properties, linked assets),
  // so unlike other routes it is a first-class tab and is never swapped for the Agent tab.
  const { pathname } = useLocation()
  const isBuildRoute = pathname === '/build' || pathname.startsWith('/build/')
  const selection = useInspectorHost()?.selection
  const contextual = pathname === '/tasks' || pathname === '/tags' || pathname === '/trash'
  // On the Library route the only page that registers a selection is Quick Look, which hands its
  // region-aware inspector to the Details tab so the drawer stays the one global sidebar beside it.
  const quickLookInspecting = isLibraryRoute && Boolean(selection)
  const leftWidth = useUIStore(s => s.sidebarCollapsed ? 0 : s.leftDrawerWidth)
  const detailsIsPanel = isLibraryRoute || hasRightDetailsPanel(pathname)
  const canOpenDetails = isLibraryRoute || canOpenRightDetails(pathname, Boolean(selection))

  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerWidth = useUIStore((s) => s.rightDrawerWidth)
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const selectedAssetIds = useUIStore((s) => s.selectedAssetIds)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const agentStreaming = useUIStore((s) => s.agentStreaming)
  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const dockAgent = useUIStore((s) => s.dockAgent)
  const setRightDrawerMode = useUIStore((s) => s.setRightDrawerMode)
  const setRightDrawerWidth = useUIStore((s) => s.setRightDrawerWidth)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)

  const [resizing, setResizing] = useState(false)
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  )
  const dragCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      dragCleanupRef.current?.()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.shiftKey || e.key !== '.' || !(e.metaKey || e.ctrlKey)) {
        return
      }
      e.preventDefault()
      const s = useUIStore.getState()
      const currentlyExpanded = s.rightDrawerMode === 'pinned' && s.inspectorOpen
      if (!currentlyExpanded && !canOpenDetails && s.inspectorTab === 'details') {
        s.setInspectorTab('ai')
        s.setRightDrawerMode('pinned')
      } else {
        s.toggleInspector()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canOpenDetails])

  const overlay = !isMobile && isRightDrawerOverlay(viewportWidth, leftWidth)
  const maxAllowedWidth = getMaxRightDrawerWidth(viewportWidth - (overlay ? 0 : leftWidth))
  const effectiveWidth = Math.min(maxAllowedWidth, Math.max(RIGHT_DRAWER_WIDTH_MIN, rightDrawerWidth))

  const handleResizerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isMobile) return
    e.preventDefault()
    dragCleanupRef.current?.()
    setResizing(true)
    dragCleanupRef.current = startRightDrawerDragResize(
      e.clientX,
      effectiveWidth,
      width => setRightDrawerWidth(Math.min(width, maxAllowedWidth)),
      () => {
        setResizing(false)
        dragCleanupRef.current = null
      },
    )
  }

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
            {agentStreaming && inspectorTab !== 'ai' && <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)]" />}
          </span>
        ),
        icon: <MessageSquareText className="h-3 w-3" />,
        testId: 'inspector-tab-ai',
      },
    ],
    [agentStreaming, dt, inspectorTab, isBuildRoute, t],
  )

  const handleFilterField = (field: 'tag' | 'color' | 'type', val: string) =>
    navigate(buildLibraryUrl({ ...urlParams, q: toggleQueryPredicate(urlParams.q ?? '', field, val) }))

  const isExpanded = rightDrawerMode === 'pinned' && inspectorOpen
  const panelRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!isExpanded || !(isMobile || overlay)) return
    const previous = document.activeElement
    const panel = panelRef.current
    panel?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
      if (document.querySelector('[data-popover-open="true"], [role="dialog"]:not([data-testid="right-inspector"])')) return
      event.preventDefault()
      setRightDrawerMode('collapsed')
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [isExpanded, isMobile, overlay, setRightDrawerMode])
  const collapseLabel = locale === 'zh-CN' ? '收起右侧栏' : 'Collapse right sidebar'

  // Expand control lives exclusively in TopQueryBar (`top-expand-right-btn`, Cmd/Ctrl+.) —
  // never render a duplicate floating ear handle inside the main canvas.
  if (!isExpanded) {
    return null
  }

  const drawerWidthStyle = isMobile ? undefined : { width: `${effectiveWidth}px` }

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      role={isMobile || overlay ? 'dialog' : undefined}
      aria-label={locale === 'zh-CN' ? '右侧栏' : 'Right sidebar'}
      data-testid="right-inspector"
      data-overlay={overlay || undefined}
      data-resizing={resizing ? 'true' : undefined}
      style={drawerWidthStyle}
      className={`${
        overlay
          ? `fixed inset-y-0 right-0 ${quickLookInspecting ? 'z-[calc(var(--z-lightbox-stage)_+_1)]' : 'z-40'} shadow-[var(--shadow-float)]`
          : 'relative'
      } flex h-full shrink-0 flex-col overflow-hidden transition-none ${
        isMobile ? 'w-full rounded-l-2xl rounded-r-none' : 'border-l border-[var(--line)] rounded-none'
      }`}
    >
      {!isMobile && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={locale === 'zh-CN' ? '拖拽调整右侧栏宽度' : 'Resize right sidebar'}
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
          className="group absolute inset-y-0 left-0 z-20 flex w-[6px] cursor-col-resize select-none touch-none items-stretch justify-start focus-visible:outline-none"
        >
          <span
            aria-hidden="true"
            className={`h-full w-[2px] transition-colors ${
              resizing
                ? 'bg-[var(--signal)]'
                : 'bg-transparent group-hover:bg-[var(--signal)]/55 group-focus-visible:bg-[var(--signal)]'
            }`}
          />
        </div>
      )}

      <div
        data-testid="right-drawer-header"
        data-pinned="true"
        className={`weft-header relative z-10 flex h-[52px] max-md:h-14 shrink-0 items-center justify-between gap-2 ${
          !isMobile ? 'weft-titlebar-drag' : ''
        } ${
          !isMobile && platform.isDesktopWinOrLinux
            ? 'pl-2.5 pr-[max(var(--mygo-titlebar-inset-right,var(--mygo-titlebar-right,138px)),138px)]'
            : 'px-3'
        }`}
      >
        <div className="flex min-w-0 items-center gap-1">
          <SegmentedPill
            value={detailsIsPanel ? inspectorTab : 'ai'}
            onChange={tab => {
              if (tab === 'ai') return dockAgent(true)
              useUIStore.setState({ agentLocked: false })
              setInspectorTab(tab)
            }}
            options={detailsIsPanel ? tabOptions : tabOptions.slice(1)}
            size="xs"
            ariaLabel={t('inspector.details')}
          />
          {(contextual || isLibraryRoute) && inspectorTab === 'ai' && <AgentLockButton />}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip label={collapseLabel} keys={drawerShortcutKeys} side="left">
            <button
              type="button"
              data-testid="right-drawer-collapse-btn"
              aria-label={collapseLabel}
              onClick={() => setRightDrawerMode('collapsed')}
              className="weft-icon-btn"
            >
              <PanelRightClose size={16} strokeWidth={1.75} />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <ErrorBoundary resetKey={`${pathname}:${inspectorTab}:${selectedAssetId}`}>
        {inspectorTab === 'details' && detailsIsPanel ? (
          contextual ? (
            selection ? <InspectorOutlet /> : (
              <p className="p-4 text-sm text-[var(--ink-2)]">
                {pathname === '/tags'
                  ? (locale === 'zh-CN' ? '选择标签查看详情' : 'Select a tag to see details')
                  : (locale === 'zh-CN' ? '选择任务或画布节点查看详情' : 'Select a task or canvas node to see details')}
              </p>
            )
          ) : isBuildRoute ? (
            <BuildDocumentInspector />
          ) : quickLookInspecting ? (
            <InspectorOutlet />
          ) : selectedAssetIds.length > 1 ? (
            <SelectionPanel ids={selectedAssetIds} readOnly={daemonReadonly} onFilterByTag={(tag) => handleFilterField('tag', tag)} />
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
            <PlacePanel url={urlParams} onFilter={handleFilterField} />
          )
        ) : (
          <div className="flex h-full min-w-0 flex-col">
            {contextual && <AgentSelectionBar />}
            <div className="min-h-0 flex-1">
              <Suspense fallback={<DrawerFallback />}>
                <AiDockPanel activeQuery={urlParams.q} selectedAssetId={isLibraryRoute ? selectedAssetId : null} />
              </Suspense>
            </div>
          </div>
        )}
        </ErrorBoundary>
      </div>
    </aside>
  )
}
