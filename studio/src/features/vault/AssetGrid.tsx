import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Clock, Lock, XCircle } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { AssetQuickLookModal } from './AssetQuickLookModal'
import { VaultEmptyState } from './VaultEmptyState'
import type { VaultCardDensity, VaultGalleryLayout } from './VaultFilterBar'

interface AssetGridProps {
  assets: AssetDTO[]
  selectedId?: string
  selectedIds?: readonly string[]
  layout?: VaultGalleryLayout
  density?: VaultCardDensity
  hasActiveFilters?: boolean
  loading?: boolean
  readOnly?: boolean
  onSelect: (asset: AssetDTO) => void
  onToggleMultiSelect?: (assetId: string) => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onClearFilters?: () => void
  onSeeded?: (firstAssetId?: string) => void
}

function qaTone(qa: string): BadgeTone {
  if (qa === 'approved') return 'emerald'
  if (qa === 'rejected') return 'danger'
  return 'neutral'
}

function qaIcon(qa: string) {
  if (qa === 'approved') return <CheckCircle2 className="h-3 w-3" />
  if (qa === 'rejected') return <XCircle className="h-3 w-3" />
  return <Clock className="h-3 w-3" />
}

function isEditableElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

function gridColsClass(density: VaultCardDensity): string {
  switch (density) {
    case 'sm':
      return 'grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
    case 'lg':
      return 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3'
    default:
      return 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
  }
}

function masonryColsClass(density: VaultCardDensity): string {
  switch (density) {
    case 'sm':
      return 'columns-3 gap-2.5 sm:columns-4 lg:columns-5 xl:columns-6'
    case 'lg':
      return 'columns-1 gap-4 sm:columns-2 lg:columns-3'
    default:
      return 'columns-2 gap-3 sm:columns-3 lg:columns-4 xl:columns-5'
  }
}

export function AssetGrid({
  assets,
  selectedId,
  selectedIds = [],
  layout = 'grid',
  density = 'md',
  hasActiveFilters = false,
  loading = false,
  readOnly = false,
  onSelect,
  onToggleMultiSelect,
  onQuickQA,
  onClearFilters,
  onSeeded,
}: AssetGridProps) {
  const { t } = useI18n()
  const gridRef = useRef<HTMLDivElement>(null)
  const [quickLookOpen, setQuickLookOpen] = useState(false)

  const multiSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const selectedIndex = useMemo(
    () => (selectedId ? assets.findIndex((a) => a.id === selectedId) : -1),
    [assets, selectedId],
  )
  const selectedAsset = selectedIndex >= 0 ? assets[selectedIndex] : undefined

  const estimateColumns = useCallback((): number => {
    const el = gridRef.current
    if (!el || el.clientWidth <= 0) return 4
    const tileWidth = density === 'sm' ? 160 : density === 'lg' ? 280 : 208
    return Math.max(1, Math.floor((el.clientWidth + 12) / tileWidth))
  }, [density])

  useEffect(() => {
    if (assets.length === 0) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isEditableElement(e.target)) return
      const currentIdx = selectedIndex >= 0 ? selectedIndex : 0

      if (e.key === 'ArrowRight') {
        e.preventDefault()
        const next = assets[Math.min(assets.length - 1, currentIdx + 1)]
        if (next) onSelect(next)
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        const prev = assets[Math.max(0, currentIdx - 1)]
        if (prev) onSelect(prev)
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        const next = assets[Math.min(assets.length - 1, currentIdx + estimateColumns())]
        if (next) onSelect(next)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        const prev = assets[Math.max(0, currentIdx - estimateColumns())]
        if (prev) onSelect(prev)
        return
      }
      if (e.code === 'Space' || e.key === ' ') {
        if (selectedAsset) {
          e.preventDefault()
          setQuickLookOpen((open) => !open)
        }
        return
      }
      if (!readOnly && selectedAsset) {
        if (e.key === '1') {
          e.preventDefault()
          void onQuickQA(selectedAsset, 'approved')
        } else if (e.key === '2') {
          e.preventDefault()
          void onQuickQA(selectedAsset, 'rejected')
        } else if (e.key === '3') {
          e.preventDefault()
          void onQuickQA(selectedAsset, 'pending')
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [assets, estimateColumns, onQuickQA, onSelect, readOnly, selectedAsset, selectedIndex])

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-16 text-xs text-[var(--text-muted)]">
        {t('vault.loadingAssets')}
      </div>
    )
  }

  if (assets.length === 0) {
    return (
      <VaultEmptyState
        hasActiveFilters={hasActiveFilters}
        readOnly={readOnly}
        onClearFilters={() => onClearFilters?.()}
        onSeeded={onSeeded}
      />
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-panel)]/50 px-4 py-1.5 text-[11px] text-[var(--text-muted)]">
        <span>
          Arrows · <kbd className="rounded border border-[var(--border-hairline)] px-1">Space</kbd> Quick Look ·{' '}
          <kbd className="rounded border border-[var(--border-hairline)] px-1">1</kbd>/<kbd className="rounded border border-[var(--border-hairline)] px-1">2</kbd>/<kbd className="rounded border border-[var(--border-hairline)] px-1">3</kbd> QA ·{' '}
          <kbd className="rounded border border-[var(--border-hairline)] px-1">⌘</kbd>+Click Multi
        </span>
        <span className="font-mono tabular-nums">{t('vault.assetsCount', { count: assets.length })}</span>
      </div>

      <div ref={gridRef} className="flex-1 overflow-y-auto p-4 pb-20">
        <div
          data-testid="vault-asset-grid"
          data-layout={layout}
          className={layout === 'masonry' ? masonryColsClass(density) : gridColsClass(density)}
        >
          {assets.map((asset) => {
            const active = asset.id === selectedId
            const checked = multiSet.has(asset.id)
            const hasAlpha = Boolean(asset.blob?.has_alpha || asset.blob?.mime === 'image/png')
            const thumbUrl = resolveAssetMediaUrl(asset.id, 'thumb256')
            const fakeAlpha = Boolean(asset.blob?.fake_alpha_suspect)

            return (
              <div
                key={asset.id}
                role="button"
                tabIndex={0}
                aria-selected={active}
                data-asset-id={asset.id}
                onClick={(e) => {
                  if ((e.metaKey || e.ctrlKey) && onToggleMultiSelect) {
                    e.preventDefault()
                    onToggleMultiSelect(asset.id)
                    return
                  }
                  onSelect(asset)
                }}
                onDoubleClick={() => {
                  onSelect(asset)
                  setQuickLookOpen(true)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onSelect(asset)
                    setQuickLookOpen(true)
                  }
                }}
                className={`group flex flex-col overflow-hidden rounded-lg border text-left transition-all cursor-pointer focus:outline-none ${
                  layout === 'masonry' ? 'mb-3 break-inside-avoid' : ''
                } ${
                  checked
                    ? 'border-[var(--info)] bg-[var(--info-bg)]/25 ring-2 ring-[var(--info)]/60'
                    : active
                      ? 'border-[var(--info)] bg-[var(--bg-elevated)] ring-1 ring-[var(--info)]/50'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div
                  className={`relative w-full overflow-hidden border-b border-[var(--border-hairline)] ${
                    layout === 'grid' ? 'aspect-square' : 'min-h-[120px]'
                  } ${hasAlpha ? 'weft-checkerboard' : 'bg-[var(--bg-canvas)]'}`}
                >
                  <img
                    src={thumbUrl}
                    alt={asset.title || asset.id}
                    loading="lazy"
                    className={`w-full transition-transform duration-150 group-hover:scale-[1.02] ${
                      layout === 'grid' ? 'h-full object-contain p-1.5' : 'h-auto object-cover'
                    }`}
                  />

                  {/* Multi-select checkbox (visible on hover or when checked) */}
                  {onToggleMultiSelect && (
                    <button
                      type="button"
                      aria-label={`Select ${asset.title || asset.id}`}
                      aria-pressed={checked}
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleMultiSelect(asset.id)
                      }}
                      className={`absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded border transition-opacity cursor-pointer ${
                        checked
                          ? 'border-[var(--info)] bg-[var(--info)] text-black opacity-100'
                          : 'border-white/40 bg-black/55 text-white opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3 stroke-[3]" />}
                    </button>
                  )}

                  <div className="absolute left-1.5 top-1.5 flex flex-wrap gap-1">
                    <Badge tone={qaTone(asset.qa_status)} className="!bg-[#14161a]/88 backdrop-blur-sm">
                      {qaIcon(asset.qa_status)}
                      {asset.qa_status}
                    </Badge>
                    {fakeAlpha && (
                      <Badge
                        tone="danger"
                        title="Fake checkerboard transparency suspected"
                        className="!bg-[#2a1215]/92 backdrop-blur-sm"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        Fake α
                      </Badge>
                    )}
                  </div>

                  {asset.sensitivity === 'restricted' && (
                    <span
                      title="Restricted sensitivity (redacted in Capsule)"
                      className="absolute bottom-1.5 left-1.5 inline-flex items-center rounded bg-black/75 px-1.5 py-0.5 text-[10px] text-[var(--amber)]"
                    >
                      <Lock className="h-2.5 w-2.5" />
                    </span>
                  )}

                  {asset.blob?.palette && asset.blob.palette.length > 0 && (
                    <div className="absolute bottom-1.5 right-1.5 flex overflow-hidden rounded border border-black/40">
                      {asset.blob.palette.slice(0, 5).map((hex, i) => (
                        <span
                          key={`${hex}-${i}`}
                          className="h-2.5 w-2.5"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-1 p-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {asset.title || asset.id}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                      {asset.slot || asset.kind}
                      {asset.blob?.width && asset.blob?.height
                        ? ` · ${asset.blob.width}×${asset.blob.height}`
                        : ''}
                    </div>
                  </div>
                  {asset.view_id && (
                    <div className="truncate font-mono text-[10px] text-[var(--text-secondary)]">
                      {asset.view_id}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <AssetQuickLookModal
        open={quickLookOpen}
        asset={selectedAsset}
        readOnly={readOnly}
        onClose={() => setQuickLookOpen(false)}
        onQuickQA={onQuickQA}
      />
    </div>
  )
}
