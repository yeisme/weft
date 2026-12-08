import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BookmarkPlus } from 'lucide-react'
import {
  batchAssets,
  getVaultFacets,
  listAssets,
  listCollections,
  patchAsset,
} from '../../api/endpoints/vault'
import type { AssetDTO, AssetSortMode, AssetStage, QAStatus } from '../../api/types.gen'
import { buildLibraryUrl, parseLibraryUrlParams } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { LibraryFilterStrip } from './LibraryFilterStrip'
import { toggleQueryPredicate } from './querySyntax'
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

export function LibraryPage() {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])

  const viewMode = useUIStore((s) => s.viewMode)
  const filterStripOpen = useUIStore((s) => s.filterStripOpen)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const selectedAssetIds = useUIStore((s) => s.selectedAssetIds)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const toggleSelectAssetId = useUIStore((s) => s.toggleSelectAssetId)
  const setSelectedAssetIds = useUIStore((s) => s.setSelectedAssetIds)
  const clearSelection = useUIStore((s) => s.clearSelection)
  const openCaptureModal = useUIStore((s) => s.openCaptureModal)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const setLastQueryMs = useUIStore((s) => s.setLastQueryMs)
  const pushToast = useUIStore((s) => s.pushToast)

  const [limit, setLimit] = useState(120)
  const [gridColumns, setGridColumns] = useState(4)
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

  const facetsQuery = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    staleTime: 15_000,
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

  const invalidateVault = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
  }, [qc])

  const { fileInputRef, draggingOver, uploadFiles, handleImportTrigger } = useLibraryIngest({
    collectionId: urlParams.folder,
    writeDisabled: daemonReadonly,
    onIngested: (asset) => {
      invalidateVault()
      if (asset) setSelectedAssetId(asset.id)
    },
  })

  const lightboxIndex = urlParams.asset ? items.findIndex((a) => a.id === urlParams.asset) : -1
  const lightboxAsset = lightboxIndex >= 0 ? items[lightboxIndex] : undefined

  const handleQuickQA = useCallback(
    async (asset: AssetDTO, qa: QAStatus) => {
      if (daemonReadonly) return
      const next = await patchAsset(asset.id, { qa_status: qa }, asset.etag)
      qc.setQueryData(queryKeys.vaultAsset(next.id), next)
      invalidateVault()
    },
    [daemonReadonly, invalidateVault, qc],
  )

  const handleQuickRate = useCallback(
    async (asset: AssetDTO, rating: number) => {
      if (daemonReadonly) return
      try {
        const next = await patchAsset(asset.id, { rating }, asset.etag)
        qc.setQueryData(queryKeys.vaultAsset(next.id), next)
        invalidateVault()
        pushToast({
          tone: 'success',
          title:
            rating > 0
              ? t('library.ratedToast', { rating, title: asset.title || asset.id })
              : t('library.ratingClearedToast', { title: asset.title || asset.id }),
        })
      } catch (err) {
        pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
      }
    },
    [daemonReadonly, invalidateVault, pushToast, qc, t],
  )

  const handleAdvanceStage = useCallback(
    async (asset: AssetDTO, nextStage: AssetStage) => {
      if (daemonReadonly) return
      try {
        const next = await patchAsset(asset.id, { stage: nextStage }, asset.etag)
        qc.setQueryData(queryKeys.vaultAsset(next.id), next)
        invalidateVault()
        pushToast({
          tone: 'success',
          title: lct('hover.stageAdvancedToast', {
            stage: t(`stage.${nextStage}` as const),
            title: asset.title || asset.id,
          }),
        })
      } catch (err) {
        pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
      }
    },
    [daemonReadonly, invalidateVault, lct, pushToast, qc, t],
  )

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

  const runBatch = async (body: Omit<Parameters<typeof batchAssets>[0], 'asset_ids'>, label: string) => {
    if (daemonReadonly || selectedAssetIds.length === 0) return
    try {
      const res = await batchAssets({ asset_ids: selectedAssetIds, ...body })
      invalidateVault()
      clearSelection()
      const count = res.deleted > 0 ? res.deleted : res.updated
      pushToast({ tone: 'success', title: t('library.batchApplied', { count }) })
      if (res.change_id) {
        setUndoBanner({ changeId: res.change_id, summary: `${label} (${count})` })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Hidden file picker for browser upload */}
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

      {/* Optional collapsible glass filter strip */}
      {filterStripOpen && (
        <LibraryFilterStrip
          query={query}
          sort={sort}
          facets={facetsQuery.data}
          onChangeQuery={(nextQ) => updateUrl({ q: nextQ || undefined })}
          onChangeSort={(nextSort) => updateUrl({ sort: nextSort })}
        />
      )}

      {/* Save query as Smart Folder whisper bar */}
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

      {/* Multi-select glass batch action bar */}
      {selectedAssetIds.length > 0 && !daemonReadonly && (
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

      {/* Main Content Canvas */}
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

      {/* Drag-and-drop overlay */}
      {draggingOver && (
        <div className="pointer-events-none absolute inset-4 z-40 flex items-center justify-center rounded-[18px] border-2 border-dashed border-[var(--signal)] bg-[var(--bg-glass-strong)] text-sm font-medium text-[var(--ink)] backdrop-blur-md">
          {t('library.dropHint')}
        </div>
      )}

      {/* Lazy Universal Media Lightbox */}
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
