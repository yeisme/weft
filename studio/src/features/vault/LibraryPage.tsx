import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BookmarkPlus } from 'lucide-react'
import { getAsset, listAssets, listCollections } from '../../api/endpoints/vault'
import type { AssetDTO, AssetSortMode } from '../../api/types.gen'
import { buildLibraryUrl, parseLibraryUrlParams } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ResearchWatchModal } from '../topics/ResearchWatchModal'
import { buildAssetContextMenuItems } from './assetContextItems'
import { LibraryDropOverlay } from './LibraryDropOverlay'
import { toggleQueryPredicate } from './querySyntax'
import { useLibraryAssetActions } from './useLibraryAssetActions'
import { useLibraryIngest } from './useLibraryIngest'
import { useLibraryKeyboard } from './useLibraryKeyboard'
import { VirtualAssetGrid } from './VirtualAssetGrid'

const AssetLightbox = lazy(() =>
  import('./AssetLightbox').then((m) => ({ default: m.AssetLightbox })),
)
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
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])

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
  const setLastQueryMs = useUIStore((s) => s.setLastQueryMs)

  const [limit, setLimit] = useState(120)
  const [gridColumns, setGridColumns] = useState(4)
  const [watchTargetAsset, setWatchTargetAsset] = useState<AssetDTO | null>(null)
  const ctxMenu = useContextMenu<AssetDTO>()

  const {
    invalidateVault,
    handleQuickQA,
    handleQuickRate,
    handleAdvanceStage,
    handleAddAssetToCanvas,
    handleDeleteAsset,
    runBatch,
  } = useLibraryAssetActions()

  const query = urlParams.q ?? ''
  const sort: AssetSortMode = urlParams.sort ?? 'newest'

  const listParams = useMemo(
    () => ({
      q: query || undefined,
      collection_id: urlParams.folder || undefined,
      sort,
      limit,
    }),
    [limit, query, sort, urlParams.folder],
  )

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets(listParams),
    queryFn: ({ signal }) => listAssets(listParams, signal),
  })

  const foldersQuery = useQuery({
    queryKey: queryKeys.vaultCollections('folder'),
    queryFn: ({ signal }) => listCollections({ kind: 'folder' }, signal),
    staleTime: 30_000,
  })

  useEffect(() => {
    if (assetsQuery.data?.query_ms !== undefined) {
      setLastQueryMs(assetsQuery.data.query_ms)
    }
  }, [assetsQuery.data?.query_ms, setLastQueryMs])

  const items = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const total = assetsQuery.data?.total ?? items.length

  const updateUrl = useCallback(
    (patch: Partial<ReturnType<typeof parseLibraryUrlParams>>) => {
      navigate(buildLibraryUrl({ ...urlParams, ...patch }), { replace: true })
    },
    [navigate, urlParams],
  )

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
    return selectedAssetIds
      .map((id) => byId.get(id))
      .filter((a): a is AssetDTO => Boolean(a))
  }, [items, selectedAssetIds])

  const lightboxIndex = urlParams.asset ? items.findIndex((a) => a.id === urlParams.asset) : -1
  const deepLinkAssetQuery = useQuery({
    queryKey: queryKeys.vaultAsset(urlParams.asset ?? ''),
    queryFn: ({ signal }) => getAsset(urlParams.asset!, signal),
    enabled: Boolean(urlParams.asset && lightboxIndex < 0),
    retry: false,
  })
  const lightboxAsset = lightboxIndex >= 0 ? items[lightboxIndex] : deepLinkAssetQuery.data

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
  })

  const contextItems = useMemo(() => {
    const asset = ctxMenu.menu.data
    if (!asset) return []
    return buildAssetContextMenuItems({
      asset,
      readOnly: daemonReadonly,
      t,
      st,
      onPreview: (a) => {
        setSelectedAssetId(a.id)
        updateUrl({ asset: a.id })
      },
      onOpenExternal: (url) => void host.openExternal(url),
      onToggleStar: (a) => void handleQuickRate(a, a.rating >= 5 ? 0 : 5),
      onSetStage: (a, nextStage) => void handleAdvanceStage(a, nextStage),
      onAddToCanvas: (a) => void handleAddAssetToCanvas(a),
      onStartResearchWatch: (a) => setWatchTargetAsset(a),
      onDelete: (a) => void handleDeleteAsset(a),
    })
  }, [
    ctxMenu.menu.data,
    daemonReadonly,
    handleAddAssetToCanvas,
    handleAdvanceStage,
    handleDeleteAsset,
    handleQuickRate,
    setSelectedAssetId,
    st,
    t,
    updateUrl,
  ])

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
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
        <div className="mx-5 mt-3 flex items-center justify-between rounded-[11px] border border-[var(--line)] bg-[var(--bg-surface)]/85 px-3.5 py-1.5 text-[11px] text-[var(--ink-2)] shadow-2xs">
          <span className="truncate font-mono text-[10.5px]">
            {t('common.itemsCount', { count: total })} · {query}
          </span>
          {!daemonReadonly && (
            <button
              type="button"
              onClick={() => openSmartFolderModal({ kind: 'smart', initialQuery: query })}
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)] cursor-pointer"
            >
              <BookmarkPlus className="h-3 w-3" />
              <span>{t('query.saveAsSmartFolder')}</span>
            </button>
          )}
        </div>
      )}

      {selectedAssetIds.length === 1 && !daemonReadonly && (
        <Suspense fallback={null}>
          <LibraryBatchBar
            selectedCount={selectedAssetIds.length}
            folders={foldersQuery.data?.items ?? []}
            onSelectAll={() => setSelectedAssetIds(items.map((a) => a.id))}
            onClearSelection={clearSelection}
            onRunBatch={runBatch}
          />
        </Suspense>
      )}

      {assetsQuery.isLoading && items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-xs text-[var(--ink-3)]">
          {t('common.loading')}
        </div>
      ) : items.length === 0 ? (
        query || urlParams.folder ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 pb-24 text-center">
            <div className="text-sm font-medium text-[var(--ink)]">
              {t('library.emptyFilteredTitle')}
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-2)]">
              {t('library.emptyFilteredDesc')}
            </p>
            <Button variant="secondary" onClick={() => navigate('/library')}>
              {t('query.clearAll')}
            </Button>
          </div>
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
        <VirtualAssetGrid
          items={items}
          viewMode={viewMode}
          selectedAssetId={selectedAssetId}
          selectedAssetIds={selectedAssetIds}
          readOnly={daemonReadonly}
          onSelectAsset={(asset) => setSelectedAssetId(asset.id)}
          onOpenAsset={(asset) => {
            setSelectedAssetId(asset.id)
            updateUrl({ asset: asset.id })
          }}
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
              <Button size="sm" variant="secondary" pill onClick={() => setLimit((n) => n + 120)}>
                {t('library.loadMore', { shown: items.length, total })}
              </Button>
            ) : undefined
          }
        />
      )}

      {selectedAssets.length >= 2 && !daemonReadonly && (
        <Suspense fallback={null}>
          <LibraryBatchDock
            selectedAssets={selectedAssets}
            onRunBatch={runBatch}
            onClearSelection={clearSelection}
          />
        </Suspense>
      )}

      <LibraryDropOverlay
        draggingOver={draggingOver}
        uploading={uploading}
        uploadProgress={uploadProgress}
      />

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

      {lightboxAsset && (
        <Suspense fallback={null}>
          <AssetLightbox
            asset={lightboxAsset}
            hasPrev={lightboxIndex > 0}
            hasNext={lightboxIndex < items.length - 1}
            readOnly={daemonReadonly}
            onClose={() => updateUrl({ asset: undefined })}
            onPrev={() => {
              const prev = items[lightboxIndex - 1]
              if (prev) {
                setSelectedAssetId(prev.id)
                updateUrl({ asset: prev.id })
              }
            }}
            onNext={() => {
              const next = items[lightboxIndex + 1]
              if (next) {
                setSelectedAssetId(next.id)
                updateUrl({ asset: next.id })
              }
            }}
            onQuickQA={handleQuickQA}
            onQuickRate={handleQuickRate}
            onUpdated={() => invalidateVault()}
            onDeleted={() => {
              invalidateVault()
              updateUrl({ asset: undefined })
            }}
            onFindSimilarColor={(hex) => {
              updateUrl({ asset: undefined, q: toggleQueryPredicate(query, 'color', hex) })
            }}
            onFilterByTag={(tag) => {
              updateUrl({ asset: undefined, q: toggleQueryPredicate(query, 'tag', tag) })
            }}
            onSelectAssetId={(id) => {
              setSelectedAssetId(id)
              updateUrl({ asset: id })
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
