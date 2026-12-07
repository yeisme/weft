import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BookmarkPlus, Plus, Trash2, Upload, X } from 'lucide-react'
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
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { LibraryFilterStrip } from './LibraryFilterStrip'
import { toggleQueryPredicate } from './querySyntax'
import { useLibraryIngest } from './useLibraryIngest'
import { VirtualAssetGrid } from './VirtualAssetGrid'

const AssetLightbox = lazy(() =>
  import('./AssetLightbox').then((m) => ({ default: m.AssetLightbox })),
)

export function LibraryPage() {
  const { t } = useI18n()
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
  const [batchTag, setBatchTag] = useState('')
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

      {/* Optional collapsible hairline filter strip */}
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
        <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg-canvas)] px-4 py-1 text-[11px] text-[var(--ink-2)]">
          <span className="truncate font-mono text-[10px]">
            {t('common.itemsCount', { count: total })} · {query}
          </span>
          {!daemonReadonly && (
            <button
              type="button"
              onClick={() => openSmartFolderModal({ kind: 'smart', initialQuery: query })}
              className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] text-[var(--signal)] hover:bg-[var(--signal-bg)] cursor-pointer"
            >
              <BookmarkPlus className="h-3 w-3" />
              <span>{t('query.saveAsSmartFolder')}</span>
            </button>
          )}
        </div>
      )}

      {/* Multi-select hairline batch action bar */}
      {selectedAssetIds.length > 0 && !daemonReadonly && (
        <div
          data-testid="library-batch-bar"
          className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-4 py-1.5 text-xs"
        >
          <span className="font-medium tabular-nums text-[var(--ink)]">
            {t('library.selectedCount', { count: selectedAssetIds.length })}
          </span>
          <button
            type="button"
            onClick={() => setSelectedAssetIds(items.map((a) => a.id))}
            className="text-[11px] text-[var(--signal)] hover:underline cursor-pointer"
          >
            {t('library.selectAll')}
          </button>

          <span className="h-3.5 w-px bg-[var(--line)]" />

          <div className="flex items-center gap-1">
            <input
              value={batchTag}
              onChange={(e) => setBatchTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && batchTag.trim()) {
                  const tag = batchTag.trim().replace(/^#/, '')
                  setBatchTag('')
                  void runBatch({ add_tags: [tag] }, `+#${tag}`)
                }
              }}
              placeholder={t('library.batchTagPlaceholder')}
              className="h-7 w-36 rounded-[5px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-[11px] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </div>

          <CustomSelect
            value=""
            placeholder={t('library.batchStage')}
            variant="compact"
            className="w-28"
            ariaLabel={t('library.batchStage')}
            options={[
              { value: 'spark', label: t('stage.spark') },
              { value: 'curated', label: t('stage.curated') },
              { value: 'building', label: t('stage.building') },
              { value: 'realized', label: t('stage.realized') },
              { value: 'monetized', label: t('stage.monetized') },
            ]}
            onChange={(stage) => {
              if (stage) void runBatch({ stage: stage as AssetStage }, `stage:${stage}`)
            }}
          />

          <CustomSelect
            value=""
            placeholder={t('library.batchFolder')}
            variant="compact"
            className="w-32"
            ariaLabel={t('library.batchFolder')}
            options={(foldersQuery.data?.items ?? []).map((f) => ({ value: f.id, label: f.name }))}
            onChange={(folderId) => {
              if (folderId) void runBatch({ add_collection_id: folderId }, 'folder')
            }}
          />

          <Button
            size="xs"
            variant="danger"
            onClick={() => void runBatch({ delete: true }, t('common.delete'))}
          >
            <Trash2 className="h-3 w-3" />
            {t('common.delete')}
          </Button>

          <button
            type="button"
            onClick={clearSelection}
            aria-label={t('library.deselect')}
            className="ml-auto rounded-[5px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Canvas */}
      {assetsQuery.isLoading && items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-xs text-[var(--ink-3)]">
          {t('common.loading')}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <div className="text-sm font-medium text-[var(--ink)]">
            {query || urlParams.folder ? t('library.emptyFilteredTitle') : t('library.emptyTitle')}
          </div>
          <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-2)]">
            {query || urlParams.folder ? t('library.emptyFilteredDesc') : t('library.emptyDesc')}
          </p>
          <div className="mt-1 flex items-center gap-2">
            {query || urlParams.folder ? (
              <Button variant="secondary" onClick={() => navigate('/library')}>
                {t('query.clearAll')}
              </Button>
            ) : (
              !daemonReadonly && (
                <>
                  <Button variant="primary" onClick={() => openCaptureModal('local')}>
                    <Plus className="h-3.5 w-3.5" />
                    {t('query.capture')}
                  </Button>
                  <Button variant="secondary" onClick={() => void handleImportTrigger()}>
                    <Upload className="h-3.5 w-3.5" />
                    {t('capture.pickFiles')}
                  </Button>
                </>
              )
            )}
          </div>
        </div>
      ) : (
        <>
          <VirtualAssetGrid
            items={items}
            viewMode={viewMode}
            selectedAssetId={selectedAssetId}
            selectedAssetIds={selectedAssetIds}
            onSelectAsset={(asset) => setSelectedAssetId(asset.id)}
            onOpenAsset={(asset) => {
              setSelectedAssetId(asset.id)
              updateUrl({ asset: asset.id })
            }}
            onToggleCheck={toggleSelectAssetId}
          />

          {items.length < total && (
            <div className="flex justify-center border-t border-[var(--line)] py-2">
              <Button size="xs" variant="ghost" onClick={() => setLimit((n) => n + 120)}>
                {t('library.loadMore', { shown: items.length, total })}
              </Button>
            </div>
          )}
        </>
      )}

      {/* Drag-and-drop overlay */}
      {draggingOver && (
        <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-[8px] border-2 border-dashed border-[var(--signal)] bg-[var(--bg-canvas)]/90 text-sm font-medium text-[var(--ink)]">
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
