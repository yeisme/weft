import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AssetDTO } from '../../api/types.gen'
import { useIsMobile } from '../../app/useIsMobile'
import { Button } from '../../components/ui/Button'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useUIStore } from '../../state/ui'
import { ResearchWatchModal } from '../topics/ResearchWatchModal'
import { LibraryColorRibbon } from './LibraryColorRibbon'
import { LibraryDropOverlay } from './LibraryDropOverlay'
import { LibraryLightboxHost } from './LibraryLightboxHost'
import { LibraryEmptyState, LibraryQueryBanner } from './LibraryOverlays'
import { LibraryLayoutHost, loadSavedLibraryLayout } from './LibraryLayoutHost'
import { LibraryStatsStrip } from './LibraryStatsStrip'
import { LibraryToolbarControls, VaultKeyboardHintBar, type LibraryLayoutMode } from './LibraryToolbarControls'
import { MobileAssetSheet } from './MobileAssetSheet'
import { useLibraryAssetActions } from './useLibraryAssetActions'
import { useLibraryContextMenu } from './useLibraryContextMenu'
import { useLibraryIngest } from './useLibraryIngest'
import { useLibraryKeyboard } from './useLibraryKeyboard'
import { useLibraryPageData } from './useLibraryPageData'

const LibraryWelcomeCanvas = lazy(() =>
  import('./LibraryWelcomeCanvas').then((m) => ({ default: m.LibraryWelcomeCanvas })),
)
const LibraryBatchBar = lazy(() =>
  import('./LibraryBatchBar').then((m) => ({ default: m.LibraryBatchBar })),
)
const LibraryBatchDock = lazy(() =>
  import('./LibraryBatchDock').then((m) => ({ default: m.LibraryBatchDock })),
)

export function LibraryPage() {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const {
    urlParams, query, updateUrl, items, total, folders, isLoading, isError, error, isPartialError, isFoldersError, refetch, retryAssets, retryFolders, lightboxAsset, lightboxIndex, loadMore,
  } = useLibraryPageData()

  const viewMode = useUIStore((s) => s.viewMode)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const selectedAssetIds = useUIStore((s) => s.selectedAssetIds)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const toggleSelectAssetId = useUIStore((s) => s.toggleSelectAssetId)
  const setSelectedAssetIds = useUIStore((s) => s.setSelectedAssetIds)
  const clearSelection = useUIStore((s) => s.clearSelection)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)

  const [gridColumns, setGridColumns] = useState(4)
  const [watchTargetAsset, setWatchTargetAsset] = useState<AssetDTO | null>(null)
  const [frameless, setFrameless] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('weft-gallery-frameless') === 'true'
    } catch {
      return false
    }
  })
  const [layoutMode, setLayoutMode] = useState<LibraryLayoutMode>(loadSavedLibraryLayout)
  const handleChangeLayoutMode = (next: LibraryLayoutMode) => {
    setLayoutMode(next)
    try { localStorage.setItem('weft-library-layout', next) } catch { /* ignore */ }
  }
  const [kbdHintOpen, setKbdHintOpen] = useState(false)
  const ctxMenu = useContextMenu<AssetDTO>()

  const toggleFrameless = () => {
    setFrameless((prev) => {
      const next = !prev
      try {
        localStorage.setItem('weft-gallery-frameless', String(next))
      } catch {
        // Ignore storage errors.
      }
      return next
    })
  }

  const {
    invalidateVault, handleQuickQA, handleQuickRate, handleAdvanceStage, handleAddAssetToCanvas, handleDeleteAsset, runBatch,
  } = useLibraryAssetActions()

  const handleOpenExternal = (url: string) => {
    void host.openExternal(url).catch(() => {
      useUIStore.getState().pushToast({ tone: 'error', title: t('common.actionFailed') })
    })
  }

  const { fileInputRef, draggingOver, uploading, uploadProgress, uploadFiles, handleImportTrigger } =
    useLibraryIngest({
      collectionId: urlParams.folder,
      writeDisabled: daemonReadonly,
      onIngested: (asset) => {
        invalidateVault()
        if (asset) setSelectedAssetId(asset.id)
      },
    })

  const selectedAssets = useMemo(() => {
    if (selectedAssetIds.length === 0) return []
    const byId = new Map(items.map((a) => [a.id, a]))
    return selectedAssetIds.map((id) => byId.get(id)).filter((a): a is AssetDTO => Boolean(a))
  }, [items, selectedAssetIds])

  useEffect(() => {
    if (urlParams.asset) setSelectedAssetId(urlParams.asset)
  }, [setSelectedAssetId, urlParams.asset])

  useLibraryKeyboard({
    items,
    columns: viewMode === 'list' ? 1 : gridColumns,
    selectedAssetId,
    lightboxOpen: Boolean(lightboxAsset),
    readOnly: daemonReadonly,
    onSelectAsset: setSelectedAssetId,
    onOpenQuickLook: (id) => updateUrl({ asset: id }),
    onRateAsset: (asset, rating) => void handleQuickRate(asset, rating),
    onToggleCheck: toggleSelectAssetId,
    onFocusSearch: () => {
      const el = document.querySelector<HTMLInputElement>(
        '[data-testid="topbar-search-input"], input[type="search"], input[placeholder]',
      )
      el?.focus()
    },
    onToggleHint: () => setKbdHintOpen((o) => !o),
  })

  const contextItems = useLibraryContextMenu({
    asset: ctxMenu.menu.data,
    readOnly: daemonReadonly,
    onPreview: (a) => {
      setSelectedAssetId(a.id)
      updateUrl({ asset: a.id })
    },
    onOpenExternal: handleOpenExternal,
    onToggleStar: (a) => void handleQuickRate(a, a.rating >= 5 ? 0 : 5),
    onSetStage: (a, nextStage) => void handleAdvanceStage(a, nextStage),
    onAddToCanvas: (a) => void handleAddAssetToCanvas(a),
    onStartResearchWatch: setWatchTargetAsset,
    onDelete: (a) => void handleDeleteAsset(a),
  })

  // Phones: tapping a tile opens the asset sheet (#45). It stays closed while Quick Look or a
  // multi-selection is active.
  const sheetAsset =
    isMobile && !lightboxAsset && selectedAssetIds.length === 0 && selectedAssetId
      ? (items.find((a) => a.id === selectedAssetId) ?? null)
      : null

  const stepLightbox = (target: AssetDTO | undefined) => {
    if (!target) return
    setSelectedAssetId(target.id)
    updateUrl({ asset: target.id })
  }
  const closeLightbox = () => {
    updateUrl({ asset: undefined })
    if (isMobile) setSelectedAssetId(null)
  }
  const selectAndOpen = (asset: AssetDTO) => {
    setSelectedAssetId(asset.id)
    updateUrl({ asset: asset.id })
  }

  return (
    // `.weft-paper` is mounted once on the Library canvas (design system §4.2).
    <div className="weft-paper relative flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          if (files.length > 0) void uploadFiles(files, 'upload')
          e.target.value = ''
        }}
      />

      {query && !selectedAssetIds.length && (
        <LibraryQueryBanner
          query={query}
          total={total}
          readOnly={daemonReadonly}
          onSaveSmartFolder={() => openSmartFolderModal({ kind: 'smart', initialQuery: query })}
        />
      )}

      {selectedAssetIds.length === 1 && !daemonReadonly && (
        <Suspense fallback={null}>
          <LibraryBatchBar
            selectedCount={selectedAssetIds.length}
            folders={folders}
            foldersUnavailable={isFoldersError}
            onSelectAll={() => setSelectedAssetIds(items.map((a) => a.id))}
            onClearSelection={clearSelection}
            onRunBatch={runBatch}
          />
        </Suspense>
      )}

      <AsyncState isLoading={isLoading && items.length === 0} error={isError ? error : undefined} onRetry={refetch} className="flex-1">
      {items.length === 0 ? (
        query || urlParams.folder ? (
          <LibraryEmptyState filtered onClear={() => navigate('/library')} />
        ) : (
          <Suspense fallback={null}>
            <LibraryWelcomeCanvas
              readOnly={daemonReadonly}
              onCaptureSpark={() => openCaptureModal('local')}
              onPickFiles={() => void handleImportTrigger()}
            />
          </Suspense>
        )
      ) : (
        <>
          <div className="mx-5 mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <LibraryColorRibbon query={query} onChangeQuery={(q) => updateUrl({ q })} />
              <LibraryStatsStrip items={items} />
            </div>
            <LibraryToolbarControls
              layoutMode={layoutMode}
              onChangeLayoutMode={handleChangeLayoutMode}
              frameless={frameless}
              onToggleFrameless={toggleFrameless}
              kbdHintOpen={kbdHintOpen}
              onToggleKbdHint={() => setKbdHintOpen((o) => !o)}
            />
          </div>
          {kbdHintOpen && <VaultKeyboardHintBar />}
          {isPartialError && (
            <div
              data-testid="library-load-more-error"
              role="status"
              className="mx-5 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--danger-bg)]/45 px-3 py-2 text-xs text-[var(--ink-2)]"
            >
              <span>{t('library.loadMoreError')}</span>
              <Button size="xs" variant="secondary" onClick={retryAssets}>
                {t('common.refresh')}
              </Button>
            </div>
          )}
          {isFoldersError && (
            <div
              data-testid="library-folders-error"
              role="status"
              className="mx-5 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--danger-bg)]/45 px-3 py-2 text-xs text-[var(--ink-2)]"
            >
              <span>{t('library.foldersUnavailable')}</span>
              <Button size="xs" variant="secondary" onClick={retryFolders}>
                {t('common.refresh')}
              </Button>
            </div>
          )}
          <LibraryLayoutHost
            layoutMode={layoutMode}
            viewMode={viewMode}
            frameless={frameless}
            items={items}
            selectedAssetId={selectedAssetId}
            selectedAssetIds={selectedAssetIds}
            readOnly={daemonReadonly}
            onSelectAsset={(asset) => setSelectedAssetId(asset.id)}
            onOpenAsset={selectAndOpen}
            onToggleCheck={toggleSelectAssetId}
            onQuickRate={(asset, rating) => void handleQuickRate(asset, rating)}
            onAdvanceStage={(asset, nextStage) => void handleAdvanceStage(asset, nextStage)}
            onContextMenuAsset={(e, asset) => {
              setSelectedAssetId(asset.id)
              ctxMenu.openMenu(e, asset)
            }}
            onColumnsChange={setGridColumns}
            footer={
              items.length < total ? (
                <Button size="sm" variant="secondary" pill onClick={loadMore}>
                  {t('library.loadMore', { shown: items.length, total })}
                </Button>
              ) : undefined
            }
          />
        </>
      )}
      </AsyncState>

      {selectedAssets.length >= 2 && !daemonReadonly && (
        <Suspense fallback={null}>
          <LibraryBatchDock
            selectedAssets={selectedAssets}
            onRunBatch={runBatch}
            onClearSelection={clearSelection}
          />
        </Suspense>
      )}

      <LibraryDropOverlay draggingOver={draggingOver} uploading={uploading} uploadProgress={uploadProgress} />

      <ContextMenu
        open={ctxMenu.menu.open}
        x={ctxMenu.menu.x}
        y={ctxMenu.menu.y}
        items={contextItems}
        onClose={ctxMenu.closeMenu}
        ariaLabel={st('ctx.menuAria')}
        testId="asset-context-menu"
      />

      {watchTargetAsset && (
        <ResearchWatchModal
          key={`watch-asset-${watchTargetAsset.id}`}
          open
          targetKind="asset"
          targetId={watchTargetAsset.id}
          defaultName={watchTargetAsset.title || watchTargetAsset.id}
          defaultUrls={watchTargetAsset.source_url ? [watchTargetAsset.source_url] : []}
          readOnly={daemonReadonly}
          onClose={() => setWatchTargetAsset(null)}
        />
      )}

      <LibraryLightboxHost
        asset={lightboxAsset}
        siblings={items}
        selectedAssets={selectedAssets}
        readOnly={daemonReadonly}
        query={query}
        onClose={closeLightbox}
        onPrev={() => stepLightbox(lightboxIndex > 0 ? items[lightboxIndex - 1] : undefined)}
        onNext={() => stepLightbox(items[lightboxIndex + 1])}
        onSelectAssetId={(id) => stepLightbox(items.find((a) => a.id === id))}
        onQuickQA={handleQuickQA}
        onQuickRate={handleQuickRate}
        onUpdated={() => invalidateVault()}
        onDeleted={() => {
          invalidateVault()
          updateUrl({ asset: undefined })
        }}
        onExitToQuery={(q) => updateUrl({ asset: undefined, q })}
      />

      {sheetAsset && (
        <MobileAssetSheet
          asset={sheetAsset}
          readOnly={daemonReadonly}
          onRate={(asset, rating) => void handleQuickRate(asset, rating)}
          onUpdated={() => invalidateVault()}
          onOpenLightbox={(asset) => updateUrl({ asset: asset.id })}
          onClose={() => setSelectedAssetId(null)}
        />
      )}
    </div>
  )
}
