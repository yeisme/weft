import { useCallback, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Loader2, Upload } from 'lucide-react'
import {
  getVaultFacets,
  listAssets,
  listCollections,
  patchAsset,
} from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { buildKitsUrl, parseVaultUrlParams, type VaultUrlParams } from '../../app/router'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetLightbox } from './AssetLightbox'
import { UNIVERSAL_MEDIA_ACCEPT } from './media/mediaKind'
import { useVaultIngest } from './useVaultIngest'
import { VaultDock } from './VaultDock'
import {
  VaultMasonry,
  type VaultCardDensity,
  type VaultGalleryLayout,
} from './VaultMasonry'
import { getQaLabel } from './vaultConstants'

export function VaultPage() {
  const { locale, t } = useI18n()
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const [layout, setLayout] = useState<VaultGalleryLayout>('masonry')
  const [density, setDensity] = useState<VaultCardDensity>('md')
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const filters = useMemo(() => parseVaultUrlParams(searchParams), [searchParams])

  const queryParams = useMemo(
    () => ({
      q: filters.q,
      slot: filters.slot,
      qa: filters.qa,
      color: filters.color,
      aspect: filters.aspect,
      alpha: filters.alpha,
      collection_id: filters.collection,
    }),
    [
      filters.alpha,
      filters.aspect,
      filters.collection,
      filters.color,
      filters.q,
      filters.qa,
      filters.slot,
    ],
  )

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets(queryParams),
    queryFn: ({ signal }) => listAssets(queryParams, signal),
    enabled: filters.view === 'grid',
  })

  const collectionsQuery = useQuery({
    queryKey: queryKeys.vaultCollections(),
    queryFn: ({ signal }) => listCollections(undefined, signal),
    enabled: filters.view === 'grid',
  })

  const facetsQuery = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    enabled: filters.view === 'grid',
    staleTime: 20_000,
  })

  const assets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const collections = useMemo(
    () => collectionsQuery.data?.items ?? [],
    [collectionsQuery.data?.items],
  )

  const updateUrl = useCallback(
    (patch: Partial<VaultUrlParams>) => {
      const next = new URLSearchParams(searchParams)
      for (const [key, val] of Object.entries(patch)) {
        if (val && !(key === 'view' && val === 'grid')) next.set(key, val)
        else next.delete(key)
      }
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  const invalidateVault = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
  }, [qc])

  const {
    fileInputRef,
    draggingOver,
    uploading,
    uploadBrowserFiles,
    handleImportTrigger,
    handlePasteAction,
  } = useVaultIngest({
    defaultSlot: filters.slot,
    writeDisabled,
    onIngested: invalidateVault,
  })

  if (filters.view === 'slots') {
    return <Navigate to={buildKitsUrl({ kit: filters.kit })} replace />
  }
  if (filters.view === 'contact') {
    return <Navigate to={buildKitsUrl({ mode: 'contact' })} replace />
  }

  const lightboxIndex = filters.asset ? assets.findIndex((a) => a.id === filters.asset) : -1
  const lightboxAsset = lightboxIndex >= 0 ? assets[lightboxIndex] : undefined

  const hasActiveFilters = Boolean(
    filters.q ||
      filters.slot ||
      filters.qa ||
      filters.color ||
      filters.aspect ||
      filters.alpha ||
      filters.collection,
  )

  const clearGalleryFilters = () =>
    updateUrl({
      q: undefined,
      slot: undefined,
      qa: undefined,
      color: undefined,
      aspect: undefined,
      alpha: undefined,
      collection: undefined,
    })

  const handleQuickQA = async (asset: AssetDTO, qa: QAStatus) => {
    if (writeDisabled) return
    try {
      const ifMatch = asset.etag || `W/"${asset.revision}"`
      await patchAsset(asset.id, { qa_status: qa }, ifMatch)
      invalidateVault()
      pushToast({
        tone: qa === 'approved' ? 'success' : qa === 'rejected' ? 'warning' : 'info',
        title: `${asset.title || asset.id} · ${getQaLabel(qa, locale)}`,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--bg-canvas)]">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={UNIVERSAL_MEDIA_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length > 0) void uploadBrowserFiles(files, 'upload')
        }}
      />

      <VaultMasonry
        assets={assets}
        selectedIds={selectedIds}
        layout={layout}
        density={density}
        hasActiveFilters={hasActiveFilters}
        loading={assetsQuery.isLoading}
        readOnly={writeDisabled}
        onOpenLightbox={(asset) => updateUrl({ asset: asset.id })}
        onToggleMultiSelect={(assetId) =>
          setSelectedIds((prev) =>
            prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId],
          )
        }
        onQuickQA={handleQuickQA}
        onClearFilters={clearGalleryFilters}
        onImportClick={() => void handleImportTrigger()}
        onPasteClick={() => void handlePasteAction()}
        onSeeded={() => invalidateVault()}
      />

      <VaultDock
        filters={filters}
        facets={facetsQuery.data}
        collections={collections}
        totalFallback={assetsQuery.data?.total ?? assets.length}
        layout={layout}
        density={density}
        selectedIds={selectedIds}
        hasActiveFilters={hasActiveFilters}
        readOnly={writeDisabled}
        onUpdateUrl={(patch) => {
          setSelectedIds([])
          updateUrl(patch)
        }}
        onClearAllFilters={() => {
          setSelectedIds([])
          clearGalleryFilters()
        }}
        onChangeLayout={setLayout}
        onChangeDensity={setDensity}
        onClearSelection={() => setSelectedIds([])}
        onBulkCompleted={() => setSelectedIds([])}
      />

      <AssetLightbox
        asset={lightboxAsset}
        hasPrev={lightboxIndex > 0}
        hasNext={lightboxIndex >= 0 && lightboxIndex < assets.length - 1}
        readOnly={writeDisabled}
        onClose={() => updateUrl({ asset: undefined })}
        onPrev={() => {
          const prev = assets[lightboxIndex - 1]
          if (prev) updateUrl({ asset: prev.id })
        }}
        onNext={() => {
          const next = assets[lightboxIndex + 1]
          if (next) updateUrl({ asset: next.id })
        }}
        onQuickQA={handleQuickQA}
        onUpdated={() => invalidateVault()}
        onDeleted={() => {
          updateUrl({ asset: undefined })
          invalidateVault()
        }}
        onFindSimilarColor={(hex) => updateUrl({ color: hex })}
        onSelectAssetId={(assetId) => updateUrl({ asset: assetId })}
      />

      {(draggingOver || uploading) && (
        <div
          data-testid="vault-drop-veil"
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md"
        >
          <div className="weft-glass flex flex-col items-center gap-3 rounded-3xl px-10 py-8 text-center">
            {uploading ? (
              <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" />
            ) : (
              <Upload className="h-8 w-8 text-[var(--accent)]" />
            )}
            <div className="text-base font-semibold text-[var(--text-primary)]">
              {t('vault.dropVeilTitle')}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{t('vault.dropVeilSubtitle')}</p>
          </div>
        </div>
      )}
    </div>
  )
}
