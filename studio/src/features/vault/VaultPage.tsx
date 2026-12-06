import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Grid2X2, Grid3X3, Images, Layers } from 'lucide-react'
import { listAssets, listCollections, patchAsset } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { parseVaultUrlParams, type VaultUrlParams, type VaultViewMode } from '../../app/router'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetGrid } from './AssetGrid'
import { AssetInspector } from './AssetInspector'
import { BulkActionBar } from './BulkActionBar'
import { CollectionRail } from './CollectionRail'
import { ContactSheet } from './ContactSheet'
import { IngestDrop } from './IngestDrop'
import { SlotBoard } from './SlotBoard'
import {
  VaultFilterBar,
  type VaultCardDensity,
  type VaultGalleryLayout,
} from './VaultFilterBar'

export function VaultPage() {
  const { t } = useI18n()
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const [layout, setLayout] = useState<VaultGalleryLayout>('grid')
  const [density, setDensity] = useState<VaultCardDensity>('md')
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const filters = useMemo(() => parseVaultUrlParams(searchParams), [searchParams])
  const isGalleryView = filters.view === 'grid'

  const queryParams = useMemo(
    () =>
      isGalleryView
        ? {
            q: filters.q,
            slot: filters.slot,
            qa: filters.qa,
            color: filters.color,
            aspect: filters.aspect,
            alpha: filters.alpha,
            collection_id: filters.collection,
          }
        : {},
    [
      filters.alpha,
      filters.aspect,
      filters.collection,
      filters.color,
      filters.q,
      filters.qa,
      filters.slot,
      isGalleryView,
    ],
  )

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets(queryParams),
    queryFn: ({ signal }) => listAssets(queryParams, signal),
  })

  const collectionsQuery = useQuery({
    queryKey: queryKeys.vaultCollections(),
    queryFn: ({ signal }) => listCollections(undefined, signal),
  })

  const assets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const collections = useMemo(
    () => collectionsQuery.data?.items ?? [],
    [collectionsQuery.data?.items],
  )

  const selectedAsset = useMemo(() => {
    if (!assets.length) return undefined
    if (filters.asset) {
      return assets.find((a) => a.id === filters.asset) ?? assets[0]
    }
    return assets[0]
  }, [assets, filters.asset])

  const hasActiveFilters = Boolean(
    filters.q ||
      filters.slot ||
      filters.qa ||
      filters.color ||
      filters.aspect ||
      filters.alpha ||
      filters.collection,
  )

  const updateUrl = (patch: Partial<VaultUrlParams>) => {
    const next = new URLSearchParams(searchParams)
    for (const [key, val] of Object.entries(patch)) {
      if (val && !(key === 'view' && val === 'grid')) {
        next.set(key, val)
      } else {
        next.delete(key)
      }
    }
    setSearchParams(next, { replace: true })
  }

  const clearGalleryFilters = () => {
    updateUrl({
      q: undefined,
      slot: undefined,
      qa: undefined,
      color: undefined,
      aspect: undefined,
      alpha: undefined,
      collection: undefined,
    })
  }

  const handleToggleMultiSelect = (assetId: string) => {
    setSelectedIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId],
    )
  }

  const handleQuickQA = async (asset: AssetDTO, qa: QAStatus) => {
    if (writeDisabled) return
    try {
      const ifMatch = asset.etag || `W/"${asset.revision}"`
      await patchAsset(asset.id, { qa_status: qa }, ifMatch)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      pushToast({
        tone: qa === 'approved' ? 'success' : qa === 'rejected' ? 'warning' : 'info',
        title: `Marked ${asset.title || asset.id} as ${qa}`,
      })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'QA update failed',
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const viewTabs: Array<{ id: VaultViewMode; label: string; icon: typeof Grid2X2 }> = [
    { id: 'grid', label: t('vault.tabGallery'), icon: Grid2X2 },
    { id: 'slots', label: t('vault.tabSlots'), icon: Layers },
    { id: 'contact', label: t('vault.tabContact'), icon: Grid3X3 },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Context-Aware Vault Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <Images className="h-4 w-4 text-[var(--text-muted)]" />
            {t('vault.title')}
          </h1>

          <div
            role="tablist"
            aria-label="Vault view mode"
            className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5"
          >
            {viewTabs.map((tab) => {
              const Icon = tab.icon
              const active = filters.view === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSelectedIds([])
                    updateUrl({ view: tab.id, kit: tab.id === 'slots' ? filters.kit : undefined })
                  }}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Gallery-only Visual Filter Bar & Ingest Strip */}
      {isGalleryView && (
        <>
          <VaultFilterBar
            filters={filters}
            layout={layout}
            density={density}
            onUpdateUrl={updateUrl}
            onChangeLayout={setLayout}
            onChangeDensity={setDensity}
          />
          <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-panel)]/50 px-4 py-2">
            <IngestDrop
              defaultSlot={filters.slot}
              readOnly={writeDisabled}
              onIngested={(ingested) => {
                void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
                if (ingested) updateUrl({ asset: ingested.id })
              }}
            />
          </div>
        </>
      )}

      {/* Main Content Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {isGalleryView && (
          <>
            <CollectionRail
              collections={collections}
              activeCollectionId={filters.collection}
              totalAssetsCount={!hasActiveFilters ? assetsQuery.data?.total : undefined}
              onSelectCollection={(colId) => {
                setSelectedIds([])
                updateUrl({ collection: colId })
              }}
              onOpenKitInBoard={(kitId) => {
                setSelectedIds([])
                updateUrl({ view: 'slots', kit: kitId })
              }}
            />

            <AssetGrid
              assets={assets}
              selectedId={selectedAsset?.id}
              selectedIds={selectedIds}
              layout={layout}
              density={density}
              hasActiveFilters={hasActiveFilters}
              loading={assetsQuery.isLoading}
              readOnly={writeDisabled}
              onSelect={(asset) => updateUrl({ asset: asset.id })}
              onToggleMultiSelect={handleToggleMultiSelect}
              onQuickQA={handleQuickQA}
              onClearFilters={clearGalleryFilters}
              onSeeded={(firstId) => {
                if (firstId) updateUrl({ asset: firstId })
              }}
            />

            {selectedAsset && (
              <AssetInspector
                key={`${selectedAsset.id}:${selectedAsset.revision}`}
                asset={selectedAsset}
                readOnly={writeDisabled}
                onUpdated={() =>
                  void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
                }
                onDeleted={() => {
                  updateUrl({ asset: undefined })
                  void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
                }}
                onFindSimilarColor={(hex) => updateUrl({ color: hex })}
              />
            )}

            <BulkActionBar
              selectedIds={selectedIds}
              collections={collections}
              readOnly={writeDisabled}
              onClearSelection={() => setSelectedIds([])}
              onCompleted={() => setSelectedIds([])}
            />
          </>
        )}

        {filters.view === 'slots' &&
          (assetsQuery.isLoading ? (
            <div className="flex flex-1 items-center justify-center text-xs text-[var(--text-muted)]">
              Loading 9-slot board assets…
            </div>
          ) : (
            <SlotBoard
              key={assets.length > 0 ? 'slots-ready' : 'slots-empty'}
              assets={assets}
              initialKitId={filters.kit}
              readOnly={writeDisabled}
            />
          ))}

        {filters.view === 'contact' && (
          <ContactSheet
            assets={assets}
            readOnly={writeDisabled}
            onQuickQA={handleQuickQA}
          />
        )}
      </div>
    </div>
  )
}
