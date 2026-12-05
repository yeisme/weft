import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Lock,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'

interface AssetGridProps {
  assets: AssetDTO[]
  selectedId?: string
  loading?: boolean
  readOnly?: boolean
  onSelect: (asset: AssetDTO) => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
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

export function AssetGrid({
  assets,
  selectedId,
  loading = false,
  readOnly = false,
  onSelect,
  onQuickQA,
}: AssetGridProps) {
  const gridRef = useRef<HTMLDivElement>(null)
  const [quickLookOpen, setQuickLookOpen] = useState(false)
  const [checkerBackdrop, setCheckerBackdrop] = useState(true)

  const selectedIndex = useMemo(
    () => (selectedId ? assets.findIndex((a) => a.id === selectedId) : -1),
    [assets, selectedId],
  )
  const selectedAsset = selectedIndex >= 0 ? assets[selectedIndex] : undefined

  const estimateColumns = useCallback((): number => {
    const el = gridRef.current
    if (!el || el.clientWidth <= 0) return 4
    return Math.max(1, Math.floor((el.clientWidth + 12) / 208))
  }, [])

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
        const step = estimateColumns()
        const next = assets[Math.min(assets.length - 1, currentIdx + step)]
        if (next) onSelect(next)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        const step = estimateColumns()
        const prev = assets[Math.max(0, currentIdx - step)]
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
        Loading Vault assets…
      </div>
    )
  }

  if (assets.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center text-xs text-[var(--text-muted)]">
        <p className="text-[var(--text-secondary)]">No Vault assets match the active filters.</p>
        <p>Upload, drop, or paste (⌘V) PNG/WebP/JPEG references to begin darkroom QA.</p>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-panel)]/50 px-4 py-1.5 text-[11px] text-[var(--text-muted)]">
        <span>
          Arrows navigate · <kbd className="rounded border border-[var(--border-hairline)] px-1">Space</kbd> Quick Look ·{' '}
          <kbd className="rounded border border-[var(--border-hairline)] px-1">1</kbd> Approve ·{' '}
          <kbd className="rounded border border-[var(--border-hairline)] px-1">2</kbd> Reject ·{' '}
          <kbd className="rounded border border-[var(--border-hairline)] px-1">3</kbd> Pending
        </span>
        <span className="font-mono">{assets.length} assets</span>
      </div>

      <div ref={gridRef} className="flex-1 overflow-y-auto p-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {assets.map((asset) => {
            const active = asset.id === selectedId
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
                onClick={() => onSelect(asset)}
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
                  active
                    ? 'border-[var(--info)] bg-[var(--bg-elevated)] ring-1 ring-[var(--info)]/60'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div
                  className={`relative aspect-square w-full overflow-hidden border-b border-[var(--border-hairline)] ${
                    hasAlpha ? 'weft-checkerboard' : 'bg-[var(--bg-canvas)]'
                  }`}
                >
                  <img
                    src={thumbUrl}
                    alt={asset.title || asset.id}
                    loading="lazy"
                    className="h-full w-full object-contain p-1.5 transition-transform duration-150 group-hover:scale-[1.02]"
                  />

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
                      className="absolute right-1.5 top-1.5 inline-flex items-center rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-[var(--amber)]"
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

                <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {asset.title || asset.id}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--text-muted)]">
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

      {/* Spacebar Quick Look Darkroom Modal */}
      <Modal
        open={quickLookOpen && Boolean(selectedAsset)}
        onClose={() => setQuickLookOpen(false)}
        widthClass="max-w-4xl"
        title={
          <span className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-[var(--text-muted)]" />
            <span>{selectedAsset?.title || selectedAsset?.id}</span>
          </span>
        }
        subtitle={
          selectedAsset && (
            <span className="font-mono text-[11px]">
              {selectedAsset.id}
              {selectedAsset.blob?.width && selectedAsset.blob?.height
                ? ` · ${selectedAsset.blob.width}×${selectedAsset.blob.height}`
                : ''}
              {selectedAsset.blob?.mime ? ` · ${selectedAsset.blob.mime}` : ''}
            </span>
          )
        }
      >
        {selectedAsset && (
          <div className="space-y-4">
            <div
              className={`relative flex max-h-[60vh] min-h-[300px] items-center justify-center overflow-hidden rounded-lg border border-[var(--border-hairline)] ${
                checkerBackdrop ? 'weft-checkerboard' : 'bg-[#0b0c0e]'
              }`}
            >
              <img
                src={resolveAssetMediaUrl(selectedAsset.id, 'preview1024')}
                alt={selectedAsset.title || selectedAsset.id}
                className="max-h-[58vh] max-w-full object-contain"
              />
              {selectedAsset.blob?.fake_alpha_suspect && (
                <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-medium text-[var(--danger)] backdrop-blur-sm">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Fake checkerboard transparency suspected
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant={selectedAsset.qa_status === 'approved' ? 'primary' : 'secondary'}
                  disabled={readOnly}
                  onClick={() => void onQuickQA(selectedAsset, 'approved')}
                >
                  1 · Approve
                </Button>
                <Button
                  size="xs"
                  variant={selectedAsset.qa_status === 'rejected' ? 'danger' : 'secondary'}
                  disabled={readOnly}
                  onClick={() => void onQuickQA(selectedAsset, 'rejected')}
                >
                  2 · Reject
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={readOnly}
                  onClick={() => void onQuickQA(selectedAsset, 'pending')}
                >
                  3 · Pending
                </Button>
              </div>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setCheckerBackdrop((v) => !v)}
              >
                Backdrop: {checkerBackdrop ? 'Checkerboard' : 'Dark Matte'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
