import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Grid2X2, Grid3X3, Images, Layers, Search, X } from 'lucide-react'
import { listAssets, patchAsset } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { parseVaultUrlParams, type VaultUrlParams, type VaultViewMode } from '../../app/router'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetGrid } from './AssetGrid'
import { AssetInspector } from './AssetInspector'
import { ContactSheet } from './ContactSheet'
import { IngestDrop } from './IngestDrop'
import { SlotBoard } from './SlotBoard'
import { CANONICAL_SLOTS, QA_STATUSES } from './vaultConstants'

const VIEW_TABS: Array<{ id: VaultViewMode; label: string; icon: typeof Grid2X2 }> = [
  { id: 'grid', label: 'Gallery', icon: Grid2X2 },
  { id: 'slots', label: '9-Slot Board', icon: Layers },
  { id: 'contact', label: 'Contact Sheet & A/B', icon: Grid3X3 },
]

export function VaultPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const filters = useMemo(() => parseVaultUrlParams(searchParams), [searchParams])

  const queryParams = useMemo(
    () => ({
      q: filters.q,
      slot: filters.slot,
      qa: filters.qa,
    }),
    [filters.q, filters.qa, filters.slot],
  )

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets(queryParams),
    queryFn: ({ signal }) => listAssets(queryParams, signal),
  })

  const assets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const selectedAsset = useMemo(() => {
    if (!assets.length) return undefined
    if (filters.asset) {
      return assets.find((a) => a.id === filters.asset) ?? assets[0]
    }
    return assets[0]
  }, [assets, filters.asset])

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

  const handleQuickQA = async (asset: AssetDTO, qa: QAStatus) => {
    if (daemonReadonly) return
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

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Darkroom Vault Header & Controls */}
      <div className="space-y-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Images className="h-4 w-4 text-[var(--text-muted)]" />
              Asset Vault
            </h1>

            {/* View Mode Segmented Switcher */}
            <div
              role="tablist"
              aria-label="Vault view mode"
              className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5"
            >
              {VIEW_TABS.map((tab) => {
                const Icon = tab.icon
                const active = filters.view === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => updateUrl({ view: tab.id })}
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

          {/* Search, Slot & QA Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={filters.q ?? ''}
                onChange={(e) => updateUrl({ q: e.target.value || undefined })}
                placeholder="Search assets (CJK trigram / note)…"
                className="h-7 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] pl-8 pr-6 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {filters.q && (
                <button
                  type="button"
                  aria-label="Clear asset search"
                  onClick={() => updateUrl({ q: undefined })}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by slot"
              value={filters.slot ?? ''}
              onChange={(e) => updateUrl({ slot: e.target.value || undefined })}
              className="h-7 rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">All slots</option>
              {CANONICAL_SLOTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => updateUrl({ qa: undefined })}
                className={`rounded px-2 py-0.5 cursor-pointer ${
                  !filters.qa
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                All
              </button>
              {QA_STATUSES.map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => updateUrl({ qa: filters.qa === status ? undefined : status })}
                  className={`rounded px-2 py-0.5 capitalize cursor-pointer ${
                    filters.qa === status
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>

        <IngestDrop
          defaultSlot={filters.slot}
          readOnly={daemonReadonly}
          onIngested={(ingested) => {
            void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
            if (ingested) {
              updateUrl({ asset: ingested.id })
            }
          }}
        />
      </div>

      {/* Main Content Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {filters.view === 'grid' && (
          <>
            <AssetGrid
              assets={assets}
              selectedId={selectedAsset?.id}
              loading={assetsQuery.isLoading}
              readOnly={daemonReadonly}
              onSelect={(asset) => updateUrl({ asset: asset.id })}
              onQuickQA={handleQuickQA}
            />
            {selectedAsset && (
              <AssetInspector
                key={`${selectedAsset.id}:${selectedAsset.revision}`}
                asset={selectedAsset}
                readOnly={daemonReadonly}
                onUpdated={() =>
                  void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
                }
                onDeleted={() => {
                  updateUrl({ asset: undefined })
                  void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
                }}
              />
            )}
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
              readOnly={daemonReadonly}
            />
          ))}

        {filters.view === 'contact' && (
          <ContactSheet
            assets={assets}
            readOnly={daemonReadonly}
            onQuickQA={handleQuickQA}
          />
        )}
      </div>
    </div>
  )
}
