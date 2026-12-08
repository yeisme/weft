import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Pin, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { EdgeDockIcon } from '../components/icons/WeftIcons'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { toggleQueryPredicate } from '../features/vault/querySyntax'
import { useI18n } from '../i18n'
import { useUIStore, type InspectorTab } from '../state/ui'
import { buildLibraryUrl, type LibraryUrlParams } from './router'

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

export function RightDrawerHost({ isLibraryRoute, urlParams }: RightDrawerHostProps) {
  const { t } = useI18n()
  const navigate = useNavigate()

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
      if (!isLibraryRoute && useUIStore.getState().inspectorTab === 'details') {
        setInspectorTab('ai')
      }
      setRightDrawerPeeking(true)
    }, HOVER_OPEN_DELAY_MS)
  }, [isLibraryRoute, setInspectorTab, setRightDrawerPeeking])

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
    streamingRef.current = agentStreaming
    if (!agentStreaming && rightDrawerPeeking && !pointerInsideRef.current && !isPeekLocked()) {
      scheduleClose()
    }
  }, [agentStreaming, isPeekLocked, rightDrawerPeeking, scheduleClose])

  useEffect(() => clearTimers, [clearTimers])

  const tabOptions = useMemo(
    () =>
      [
        {
          value: 'details' as InspectorTab,
          label: t('inspector.details'),
          icon: <SlidersHorizontal className="h-3 w-3" />,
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
    [agentStreaming, t],
  )

  const isPinned = rightDrawerMode === 'pinned' && inspectorOpen
  const showPinnedRail = isPinned && (isLibraryRoute || inspectorTab === 'ai')

  const renderDrawerBody = () => (
    <div className="min-h-0 flex-1 overflow-hidden">
      {inspectorTab === 'details' ? (
        selectedAssetId ? (
          <Suspense
            fallback={<div className="p-4 text-xs text-[var(--ink-3)]">{t('common.loading')}</div>}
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
          fallback={<div className="p-4 text-xs text-[var(--ink-3)]">{t('common.loading')}</div>}
        >
          <AiDockPanel activeQuery={urlParams.q} selectedAssetId={selectedAssetId} />
        </Suspense>
      )}
    </div>
  )

  const renderHeader = (mode: 'pinned' | 'peek') => (
    <div className="flex h-[48px] shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-glass)] px-2.5">
      <SegmentedPill
        value={inspectorTab}
        onChange={setInspectorTab}
        options={tabOptions}
        size="xs"
        ariaLabel={t('inspector.details')}
      />

      {mode === 'pinned' ? (
        <button
          type="button"
          data-testid="right-drawer-collapse-btn"
          title={t('drawer.collapseToEdge')}
          aria-label={t('drawer.collapseToEdge')}
          onClick={() => setRightDrawerMode('collapsed')}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <EdgeDockIcon size={14} />
        </button>
      ) : (
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            data-testid="right-drawer-pin-btn"
            title={t('drawer.pin')}
            aria-label={t('drawer.pin')}
            onClick={() => {
              clearTimers()
              setRightDrawerMode('pinned')
            }}
            className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Pin className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="right-drawer-close-peek-btn"
            title={t('common.close')}
            aria-label={t('common.close')}
            onClick={() => {
              clearTimers()
              pointerInsideRef.current = false
              hasFocusInsideRef.current = false
              setRightDrawerPeeking(false)
            }}
            className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  )

  if (showPinnedRail) {
    return (
      <aside
        data-testid="right-inspector"
        className="weft-stage flex h-full w-[320px] shrink-0 flex-col overflow-hidden rounded-[16px]"
      >
        {renderHeader('pinned')}
        {renderDrawerBody()}
      </aside>
    )
  }

  return (
    <>
      {/* 8px invisible right-edge hover hot zone */}
      <div
        data-testid="right-edge-zone"
        aria-hidden="true"
        onMouseEnter={() => {
          pointerInsideRef.current = true
          scheduleOpen()
        }}
        onMouseLeave={() => {
          pointerInsideRef.current = false
          scheduleClose()
        }}
        className="fixed bottom-3 right-0 top-3 z-30 w-[8px]"
      />

      {/* Sleek floating edge handle capsule */}
      {!rightDrawerPeeking && (
        <button
          type="button"
          data-testid="right-edge-handle"
          title={t('drawer.edgeHandleLabel')}
          aria-label={t('drawer.edgeHandleLabel')}
          onMouseEnter={() => {
            pointerInsideRef.current = true
            scheduleOpen()
          }}
          onMouseLeave={() => {
            pointerInsideRef.current = false
            scheduleClose()
          }}
          onClick={() => {
            clearTimers()
            if (!isLibraryRoute && inspectorTab === 'details') {
              setInspectorTab('ai')
            }
            setRightDrawerPeeking(true)
          }}
          className="weft-glass-float fixed right-2.5 top-1/2 z-30 flex h-[68px] w-[18px] -translate-y-1/2 flex-col items-center justify-center gap-1.5 rounded-full transition-all duration-200 hover:w-[22px] hover:border-[var(--line-strong)] cursor-pointer"
        >
          <span
            data-testid="right-edge-status-dot"
            className={`h-1.5 w-1.5 rounded-full ${
              agentStreaming ? 'bg-[var(--ok)] animate-pulse' : 'bg-[var(--ink-3)]/55'
            }`}
          />
          <span className="h-4 w-[2px] rounded-full bg-[var(--line-strong)]" />
        </button>
      )}

      {/* Spring-sliding true floating glass card */}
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
          className="weft-glass-float fixed inset-y-3 right-3 z-40 flex w-[360px] flex-col overflow-hidden rounded-[18px] transition-transform duration-200"
          style={{ transitionTimingFunction: 'var(--ease-spring)' }}
        >
          {renderHeader('peek')}
          {renderDrawerBody()}
        </aside>
      )}
    </>
  )
}
