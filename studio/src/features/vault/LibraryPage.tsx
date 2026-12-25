import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO, AssetSortMode, VaultFacetsResponse } from '../../api/types.gen'
import { IMPORT_HERE } from '../../app/PlaceTitle'
import { useIsMobile } from '../../app/useIsMobile'
import { Button } from '../../components/ui/Button'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ResearchWatchModal } from '../topics/ResearchWatchModal'
import { LibraryActiveFilterBar } from './LibraryActiveFilterBar'
import { LibraryWorkspaceBar } from './LibraryWorkspaceBar'
import { LibraryDropOverlay } from './LibraryDropOverlay'
import { EmptyFolder, GoneFolder, NothingLoose } from './folders/EmptyFolder'
import { QuickFile } from './folders/QuickFile'
import { SubfolderPockets } from './folders/SubfolderPockets'
import { getDirectSubfolders } from './folderTree'
import { LibraryLightboxHost } from './LibraryLightboxHost'
import { LibraryEmptyState } from './LibraryOverlays'
import { LibraryLayoutHost, type LibraryLayoutHostProps } from './LibraryLayoutHost'
import { VaultKeyboardHintBar } from './LibraryDisplayMenu'
import { MobileAssetSheet } from './MobileAssetSheet'
import { PaperDragOverlay } from './PaperDragOverlay'
import { filterUnfiledSparkAssets, OPEN_INBOX_TRIAGE_EVENT } from './TriageCardDeck'
import { useLibraryAssetActions } from './useLibraryAssetActions'
import { useLibraryContextMenu } from './useLibraryContextMenu'
import { useLibraryIngest } from './useLibraryIngest'
import { useLibraryKeyboard } from './useLibraryKeyboard'
import { useLibraryPageData } from './useLibraryPageData'
import { useTrash } from './trash/useTrash'

const LibraryWelcomeCanvas = lazy(() =>
  import('./LibraryWelcomeCanvas').then((m) => ({ default: m.LibraryWelcomeCanvas })),
)
const LibraryBatchDock = lazy(() =>
  import('./LibraryBatchDock').then((m) => ({ default: m.LibraryBatchDock })),
)
const ImportWizardModal = lazy(() =>
  import('./ImportWizardModal').then((m) => ({ default: m.ImportWizardModal })),
)
const InboxTriageModal = lazy(() =>
  import('./InboxTriageModal').then((m) => ({ default: m.InboxTriageModal })),
)

export function LibraryPage() {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()
  const isMobile = useIsMobile()
  const {
    urlParams, query, updateUrl, items, total, folders, isLoading, isError, error,
    isPartialError, isFoldersError, refetch, retryAssets, retryFolders, lightboxAsset, lightboxIndex, hasMore, loadMore, loadAhead,
  } = useLibraryPageData()

  const viewMode = useUIStore((s) => s.viewMode)
  const setViewMode = useUIStore((s) => s.setViewMode)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const selectedAssetIds = useUIStore((s) => s.selectedAssetIds)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const toggleSelectAssetId = useUIStore((s) => s.toggleSelectAssetId)
  const clearSelection = useUIStore((s) => s.clearSelection)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)

  const [gridColumns, setGridColumns] = useState(4)
  const [watchTargetAsset, setWatchTargetAsset] = useState<AssetDTO | null>(null)
  const [frameless, setFrameless] = useState(() => {
    try { return typeof localStorage !== 'undefined' && localStorage.getItem('weft-gallery-frameless') === 'true' } catch { return false }
  })
  const [kbdHintOpen, setKbdHintOpen] = useState(false)
  const [triageOpen, setTriageOpen] = useState(() => searchParams.get('triage') === '1')
  const ctxMenu = useContextMenu<AssetDTO>()

  const unfiledAssets = useMemo(() => filterUnfiledSparkAssets(items), [items])

  useEffect(() => {
    const onOpenTriage = () => setTriageOpen(true)
    window.addEventListener(OPEN_INBOX_TRIAGE_EVENT, onOpenTriage)
    return () => window.removeEventListener(OPEN_INBOX_TRIAGE_EVENT, onOpenTriage)
  }, [])

  useEffect(() => {
    if (searchParams.get('triage') !== '1') return
    const next = new URLSearchParams(searchParams)
    next.delete('triage')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const sort: AssetSortMode = urlParams.sort ?? 'newest'
  // The headings of a list say the order themselves.
  const hasActiveFilters = Boolean(query) || (sort !== 'newest' && viewMode !== 'list' && viewMode !== 'ledger')
  const vaultTotal = qc.getQueryData<VaultFacetsResponse>(queryKeys.vaultFacets)?.total

  const toggleFrameless = () => setFrameless((prev) => {
    const next = !prev
    try { localStorage.setItem('weft-gallery-frameless', String(next)) } catch { /* ignore */ }
    return next
  })

  const {
    invalidateVault, handleQuickQA, handleQuickRate, handleAdvanceStage,
    handleAddAssetToCanvas, handleRemoveFromFolder,
  } = useLibraryAssetActions()
  const trash = useTrash()

  const activeFolder = useMemo(
    () => (urlParams.folder ? folders.find((f) => f.id === urlParams.folder) : undefined),
    [folders, urlParams.folder],
  )

  const place = useMemo(() => ({ folderId: urlParams.folder }), [urlParams.folder])
  const hasFolders = Boolean(activeFolder && getDirectSubfolders(folders, activeFolder.id).length)
  const [wizardOpen, setWizardOpen] = useState(false)

  const handleOpenExternal = (url: string) => {
    void host.openExternal(url).catch((err) => {
      useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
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

  useEffect(() => {
    const onImport = (e: Event) => ((e as CustomEvent<string>).detail === 'move' ? setWizardOpen(true) : void handleImportTrigger())
    window.addEventListener(IMPORT_HERE, onImport)
    return () => window.removeEventListener(IMPORT_HERE, onImport)
  }, [handleImportTrigger])

  const selectedAssets = useMemo(() => {
    if (selectedAssetIds.length === 0) return []
    const byId = new Map(items.map((a) => [a.id, a]))
    return selectedAssetIds.map((id) => byId.get(id)).filter((a): a is AssetDTO => Boolean(a))
  }, [items, selectedAssetIds])

  useEffect(() => {
    if (urlParams.asset) setSelectedAssetId(urlParams.asset)
  }, [setSelectedAssetId, urlParams.asset])

  const inspectAsset = (id: string | null) => {
    setSelectedAssetId(id)
    if (selectedAssetIds.length) clearSelection()
    const ui = useUIStore.getState()
    if (id && !isMobile && ui.inspectorOpen && !ui.agentLocked && ui.inspectorTab === 'ai') {
      ui.setInspectorTab('details')
    }
  }

  const isSingleColumn = viewMode === 'list' || viewMode === 'ledger' || viewMode === 'timeline'
  useLibraryKeyboard({
    items,
    columns: isSingleColumn ? 1 : gridColumns,
    selectedAssetId,
    lightboxOpen: Boolean(lightboxAsset),
    readOnly: daemonReadonly,
    onSelectAsset: inspectAsset,
    onOpenQuickLook: (id) => updateUrl({ asset: id }),
    onRateAsset: (asset, rating) => void handleQuickRate(asset, rating),
    onTrash: (ids) => void trash.put({ asset_ids: ids }, ids.length === 1 ? items.find((a) => a.id === ids[0])?.title : undefined),
    onToggleCheck: toggleSelectAssetId,
    onFocusSearch: () => {
      document.querySelector<HTMLInputElement>('[data-testid="sooty-query-input"], input[type="search"]')?.focus()
    },
    onToggleHint: () => setKbdHintOpen((o) => !o),
  })

  const contextItems = useLibraryContextMenu({
    asset: ctxMenu.menu.data,
    readOnly: daemonReadonly,
    onPreview: (a) => { setSelectedAssetId(a.id); updateUrl({ asset: a.id }) },
    onOpenExternal: handleOpenExternal,
    onToggleStar: (a) => void handleQuickRate(a, a.rating >= 5 ? 0 : 5),
    onSetStage: (a, nextStage) => void handleAdvanceStage(a, nextStage),
    onAddToCanvas: (a) => void handleAddAssetToCanvas(a),
    onStartResearchWatch: setWatchTargetAsset,
    onRemoveFromFolder: urlParams.folder
      ? (a) => void handleRemoveFromFolder(a, urlParams.folder!, activeFolder?.name || urlParams.folder!)
      : undefined,
    onDelete: (a) => void trash.put({ asset_ids: selectedAssetIds.includes(a.id) ? selectedAssetIds : [a.id] }, a.title),
  })

  const sheetAsset =
    isMobile && !lightboxAsset && selectedAssetIds.length === 0 && selectedAssetId
      ? (items.find((a) => a.id === selectedAssetId) ?? null)
      : null

  const stepLightbox = (target: AssetDTO | undefined) => { if (target) { setSelectedAssetId(target.id); updateUrl({ asset: target.id }) } }
  const closeLightbox = () => { updateUrl({ asset: undefined }); if (isMobile) setSelectedAssetId(null) }
  const selectAndOpen = (asset: AssetDTO) => { setSelectedAssetId(asset.id); updateUrl({ asset: asset.id }) }
  const handleChangeQuery = (nextQ: string) => updateUrl({ q: nextQ || undefined })
  const handleChangeSort = (nextSort: AssetSortMode) => updateUrl({ sort: nextSort === 'newest' ? undefined : nextSort, reverse: undefined })
  const folderHeader = activeFolder && !query && <SubfolderPockets parentId={activeFolder.id} folders={folders} readOnly={daemonReadonly} />
  const layout: LibraryLayoutHostProps = {
    viewMode, onChangeViewMode: setViewMode, names: !frameless, place, items, selectedAssetId, selectedAssetIds, readOnly: daemonReadonly,
    onSelectAsset: (asset) => inspectAsset(asset.id),
    onOpenAsset: selectAndOpen,
    onToggleCheck: toggleSelectAssetId,
    onQuickRate: (asset, rating) => void handleQuickRate(asset, rating),
    onAdvanceStage: (asset, nextStage) => void handleAdvanceStage(asset, nextStage),
    onContextMenuAsset: (e, asset) => { setSelectedAssetId(asset.id); ctxMenu.openMenu(e, asset) },
    onColumnsChange: setGridColumns,
    sort, reverse: urlParams.reverse, onSort: (next, reverse) => updateUrl({ sort: next === 'newest' ? undefined : next, reverse: reverse || undefined }),
    onNearEnd: loadAhead,
    scope: [query, urlParams.folder ?? '', urlParams.view ?? '', sort, urlParams.reverse, urlParams.deep].join('\n'),
    footer: hasMore ? (
      <Button size="sm" variant="secondary" onClick={loadMore}>
        {t('library.loadMore', { shown: items.length, total })}
      </Button>
    ) : undefined,
  }
  const clearAllFilters = () => (urlParams.folder ? updateUrl({ q: undefined, sort: undefined }) : navigate('/library'))

  const filterBar = hasActiveFilters && !selectedAssetIds.length && (
    <LibraryActiveFilterBar
      query={query} sort={sort} total={total} vaultTotal={vaultTotal} readOnly={daemonReadonly}
      onChangeQuery={handleChangeQuery} onChangeSort={handleChangeSort} onClearAll={clearAllFilters}
      onSaveSmartFolder={() => openSmartFolderModal({ kind: 'smart', initialQuery: query })}
    />
  )
  // Both scroll along with the wall. The other views keep them in place.
  const inWall = items.length > 0 && (viewMode === 'justified' || viewMode === 'grid')

  return (
    <div className="weft-canvas relative flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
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

      {(items.length > 0 || hasActiveFilters) && (
        <LibraryWorkspaceBar
          query={query} sort={sort} items={items} onChangeQuery={handleChangeQuery} onChangeSort={handleChangeSort}
          reverse={urlParams.reverse} onReverse={(on) => updateUrl({ reverse: on || undefined })}
          deep={hasFolders ? Boolean(urlParams.deep) : undefined} onDeep={(on) => updateUrl({ deep: on || undefined })}
          viewMode={viewMode} onChangeViewMode={setViewMode} names={!frameless} onToggleNames={toggleFrameless}
          kbdHintOpen={kbdHintOpen} onToggleKbdHint={() => setKbdHintOpen((o) => !o)}
        />
      )}

      {!inWall && filterBar}

      <AsyncState isLoading={isLoading && items.length === 0} error={isError ? error : undefined} onRetry={refetch} className="flex-1">
        {!inWall && folderHeader && <div className="shrink-0 px-6 pt-2">{folderHeader}</div>}
        {items.length === 0 ? (
          hasActiveFilters ? (
            <LibraryEmptyState
              filtered query={query} sort={sort}
              onChangeQuery={handleChangeQuery} onChangeSort={handleChangeSort} onClear={clearAllFilters}
            />
          ) : activeFolder ? (
            <EmptyFolder folder={activeFolder} hasFolders={hasFolders} readOnly={daemonReadonly} onImport={() => void handleImportTrigger()} />
          ) : urlParams.folder ? (
            <GoneFolder onBack={() => navigate('/library')} />
          ) : urlParams.view ? (
            <NothingLoose />
          ) : (
            <Suspense fallback={null}>
              <LibraryWelcomeCanvas readOnly={daemonReadonly} onCaptureSpark={() => openCaptureModal('local')} onPickFiles={() => void handleImportTrigger()} />
            </Suspense>
          )
        ) : (
          <>
            {kbdHintOpen && <VaultKeyboardHintBar />}
            {isPartialError && (
              <div data-testid="library-load-more-error" role="status" className="mx-5 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--danger-bg)]/45 px-3 py-2 text-xs text-[var(--ink-2)]">
                <span>{t('library.loadMoreError')}</span>
                <Button size="xs" variant="secondary" onClick={retryAssets}>{t('common.refresh')}</Button>
              </div>
            )}
            {isFoldersError && (
              <div data-testid="library-folders-error" role="status" className="mx-5 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--danger)]/30 bg-[var(--danger-bg)]/45 px-3 py-2 text-xs text-[var(--ink-2)]">
                <span>{t('library.foldersUnavailable')}</span>
                <Button size="xs" variant="secondary" onClick={retryFolders}>{t('common.refresh')}</Button>
              </div>
            )}
            <LibraryLayoutHost {...layout} header={inWall ? <>{filterBar}{folderHeader}</> : undefined} />
          </>
        )}
      </AsyncState>

      {selectedAssets.length > 0 && !daemonReadonly && (
        <Suspense fallback={null}>
          <LibraryBatchDock selectedAssets={selectedAssets} from={1} onClearSelection={clearSelection} />
        </Suspense>
      )}

      {!daemonReadonly && <QuickFile assets={selectedAssets.length || !selectedAssetId ? selectedAssets : items.filter((a) => a.id === selectedAssetId)} />}
      <LibraryDropOverlay draggingOver={draggingOver} uploading={uploading} uploadProgress={uploadProgress} />
      <PaperDragOverlay />
      {wizardOpen && (
        <Suspense fallback={null}>
          <ImportWizardModal open onClose={() => setWizardOpen(false)} folders={folders} defaultCollectionId={urlParams.folder} onImported={invalidateVault} />
        </Suspense>
      )}
      {triageOpen && (
        <Suspense fallback={null}>
          <InboxTriageModal
            open={triageOpen} initialAssets={unfiledAssets} folders={folders}
            readOnly={daemonReadonly} onMutated={invalidateVault} onClose={() => setTriageOpen(false)}
          />
        </Suspense>
      )}
      <ContextMenu open={ctxMenu.menu.open} x={ctxMenu.menu.x} y={ctxMenu.menu.y} items={contextItems} onClose={ctxMenu.closeMenu} ariaLabel={st('ctx.menuAria')} testId="asset-context-menu" />

      {watchTargetAsset && (
        <ResearchWatchModal
          key={`watch-asset-${watchTargetAsset.id}`}
          open targetKind="asset" targetId={watchTargetAsset.id}
          defaultName={watchTargetAsset.title || watchTargetAsset.id}
          defaultUrls={watchTargetAsset.source_url ? [watchTargetAsset.source_url] : []}
          readOnly={daemonReadonly} onClose={() => setWatchTargetAsset(null)}
        />
      )}

      <LibraryLightboxHost
        asset={lightboxAsset} siblings={items} total={total} selectedAssets={selectedAssets} readOnly={daemonReadonly} query={query}
        onClose={closeLightbox}
        onPrev={() => stepLightbox(lightboxIndex > 0 ? items[lightboxIndex - 1] : undefined)}
        onNext={() => stepLightbox(items[lightboxIndex + 1])}
        onSelectAssetId={(id) => stepLightbox(items.find((a) => a.id === id))}
        onQuickQA={handleQuickQA} onQuickRate={handleQuickRate} onUpdated={() => invalidateVault()}
        onDeleted={() => { invalidateVault(); updateUrl({ asset: undefined }) }}
        onExitToQuery={(q) => updateUrl({ asset: undefined, q })}
      />

      {sheetAsset && (
        <MobileAssetSheet
          asset={sheetAsset} readOnly={daemonReadonly}
          onRate={(asset, rating) => void handleQuickRate(asset, rating)}
          onUpdated={() => invalidateVault()}
          onOpenLightbox={(asset) => updateUrl({ asset: asset.id })}
          onClose={() => setSelectedAssetId(null)}
        />
      )}
    </div>
  )
}
