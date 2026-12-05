import { useMemo, useRef, useState } from 'react'
import { CheckCircle2, Clock, Columns2, Grid3X3, XCircle } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetViewID, QAStatus } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CANONICAL_SLOTS, CANONICAL_VIEWS } from './vaultConstants'

interface ContactSheetProps {
  assets: AssetDTO[]
  readOnly?: boolean
  onQuickQA?: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
}

function qaBadgeTone(qa?: string): BadgeTone {
  if (qa === 'approved') return 'emerald'
  if (qa === 'rejected') return 'danger'
  return 'neutral'
}

function qaBadgeIcon(qa?: string) {
  if (qa === 'approved') return <CheckCircle2 className="h-3 w-3" />
  if (qa === 'rejected') return <XCircle className="h-3 w-3" />
  return <Clock className="h-3 w-3" />
}

export function ContactSheet({ assets, readOnly = false, onQuickQA }: ContactSheetProps) {
  const [slotFilter, setSlotFilter] = useState<string>('')
  const [viewOverrides, setViewOverrides] = useState<Partial<Record<AssetViewID, string>>>({})
  const [leftId, setLeftId] = useState<string>(() => assets[0]?.id ?? '')
  const [rightId, setRightId] = useState<string>(() => assets[1]?.id ?? assets[0]?.id ?? '')
  const [splitPercent, setSplitPercent] = useState<number>(50)
  const wipeFrameRef = useRef<HTMLDivElement>(null)

  const filteredAssets = useMemo(
    () => (slotFilter ? assets.filter((a) => a.slot === slotFilter) : assets),
    [assets, slotFilter],
  )

  const assetsById = useMemo(() => {
    const map = new Map<string, AssetDTO>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const effectiveLeftId = leftId && assetsById.has(leftId) ? leftId : assets[0]?.id ?? ''
  const effectiveRightId =
    rightId && assetsById.has(rightId) ? rightId : assets[1]?.id ?? assets[0]?.id ?? ''

  const leftAsset = effectiveLeftId ? assetsById.get(effectiveLeftId) : undefined
  const rightAsset = effectiveRightId ? assetsById.get(effectiveRightId) : undefined

  const updateSplitFromPointer = (clientX: number) => {
    const rect = wipeFrameRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    const pct = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)))
    setSplitPercent(pct)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto bg-[var(--bg-canvas)] p-4">
      {/* 6-View CSS Grid Contact Sheet (Zero Provider Grid, Zero Canvas Compositing) */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Grid3X3 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              6-View Modular Contact Sheet (CSS Grid)
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Local inspection of independent single-view renders per modular-visual-assets-v2.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="contact-slot-filter" className="text-[11px] text-[var(--text-muted)]">
              Slot Filter
            </label>
            <select
              id="contact-slot-filter"
              value={slotFilter}
              onChange={(e) => setSlotFilter(e.target.value)}
              className="h-7 rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">All slots</option>
              {CANONICAL_SLOTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div
          data-testid="contact-sheet-grid"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {CANONICAL_VIEWS.map((view) => {
            const overrideId = viewOverrides[view.id]
            const cellAsset =
              (overrideId ? assetsById.get(overrideId) : undefined) ??
              filteredAssets.find((a) => a.view_id === view.id)
            const hasAlpha = Boolean(cellAsset?.blob?.has_alpha || cellAsset?.blob?.mime === 'image/png')

            return (
              <div
                key={view.id}
                data-testid={`contact-view-${view.id}`}
                className="flex flex-col overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
                      {view.label}
                    </div>
                    <div className="font-mono text-[9px] text-[var(--text-muted)]">{view.id}</div>
                  </div>
                  {cellAsset ? (
                    <Badge tone={qaBadgeTone(cellAsset.qa_status)}>
                      {qaBadgeIcon(cellAsset.qa_status)}
                      {cellAsset.qa_status}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">Missing</Badge>
                  )}
                </div>

                <div
                  className={`relative flex aspect-[4/3] items-center justify-center overflow-hidden ${
                    hasAlpha || !cellAsset ? 'weft-checkerboard' : 'bg-[var(--bg-canvas)]'
                  }`}
                >
                  {cellAsset ? (
                    <img
                      src={resolveAssetMediaUrl(cellAsset.id, 'preview1024')}
                      alt={`${view.label} — ${cellAsset.title || cellAsset.id}`}
                      className="h-full w-full object-contain p-2"
                    />
                  ) : (
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      No {view.shortLabel} render
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-1.5 border-t border-[var(--border-hairline)] bg-[var(--bg-panel)] px-2 py-1.5">
                  <select
                    aria-label={`Select asset for ${view.id}`}
                    value={cellAsset?.id ?? ''}
                    onChange={(e) =>
                      setViewOverrides((prev) => ({
                        ...prev,
                        [view.id]: e.target.value || undefined,
                      }))
                    }
                    className="h-6 min-w-0 flex-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-input)] px-1.5 text-[10px] text-[var(--text-secondary)]"
                  >
                    <option value="">Auto ({view.shortLabel})</option>
                    {filteredAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title || a.id}
                      </option>
                    ))}
                  </select>

                  {cellAsset && onQuickQA && !readOnly && (
                    <div className="flex shrink-0 gap-1">
                      <Button
                        size="xs"
                        variant={cellAsset.qa_status === 'approved' ? 'primary' : 'ghost'}
                        onClick={() => void onQuickQA(cellAsset, 'approved')}
                        title="Approve"
                      >
                        ✓
                      </Button>
                      <Button
                        size="xs"
                        variant={cellAsset.qa_status === 'rejected' ? 'danger' : 'ghost'}
                        onClick={() => void onQuickQA(cellAsset, 'rejected')}
                        title="Reject"
                      >
                        ✕
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Pure CSS clip-path A/B Wipe Comparison Slider */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Columns2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              A/B Wipe Comparison (CSS clip-path)
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Compare two Vault renders pixel-for-pixel without compositing distortion.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-[var(--info)]">A</span>
              <select
                aria-label="Asset A for wipe comparison"
                value={effectiveLeftId}
                onChange={(e) => setLeftId(e.target.value)}
                className="h-7 max-w-[190px] rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title || a.id}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] text-[var(--amber)]">B</span>
              <select
                aria-label="Asset B for wipe comparison"
                value={effectiveRightId}
                onChange={(e) => setRightId(e.target.value)}
                className="h-7 max-w-[190px] rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title || a.id}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {leftAsset && rightAsset ? (
          <div className="space-y-3">
            <div
              ref={wipeFrameRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId)
                updateSplitFromPointer(e.clientX)
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) {
                  updateSplitFromPointer(e.clientX)
                }
              }}
              className="relative mx-auto aspect-[16/9] max-h-[420px] w-full max-w-4xl select-none overflow-hidden rounded-lg border border-[var(--border-strong)] weft-checkerboard cursor-ew-resize"
            >
              {/* Base Layer: Asset B (Right side) */}
              <img
                src={resolveAssetMediaUrl(rightAsset.id, 'preview1024')}
                alt={`Asset B: ${rightAsset.title || rightAsset.id}`}
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain p-3"
              />

              {/* Top Clipped Layer: Asset A (Left side via pure CSS clip-path) */}
              <div
                data-testid="ab-wipe-layer-a"
                style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                className="pointer-events-none absolute inset-0 weft-checkerboard"
              >
                <img
                  src={resolveAssetMediaUrl(leftAsset.id, 'preview1024')}
                  alt={`Asset A: ${leftAsset.title || leftAsset.id}`}
                  draggable={false}
                  className="h-full w-full object-contain p-3"
                />
              </div>

              {/* Wipe Divider Line */}
              <div
                style={{ left: `${splitPercent}%` }}
                className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[var(--text-primary)] shadow-[0_0_10px_rgba(0,0,0,0.8)]"
              >
                <div className="absolute left-1/2 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-panel)] font-mono text-[10px] font-bold text-[var(--text-primary)] shadow-md">
                  ↔
                </div>
              </div>

              <div className="pointer-events-none absolute left-3 top-3">
                <Badge tone="info" className="backdrop-blur-sm">
                  A · {leftAsset.title || leftAsset.id}
                </Badge>
              </div>
              <div className="pointer-events-none absolute right-3 top-3">
                <Badge tone="amber" className="backdrop-blur-sm">
                  B · {rightAsset.title || rightAsset.id}
                </Badge>
              </div>
            </div>

            <div className="mx-auto flex max-w-4xl items-center gap-3">
              <span className="font-mono text-[11px] text-[var(--text-muted)]">A 0%</span>
              <input
                type="range"
                min={0}
                max={100}
                value={splitPercent}
                aria-label="A/B wipe split percentage"
                onChange={(e) => setSplitPercent(Number(e.target.value))}
                className="h-1.5 flex-1 accent-[var(--info)] cursor-pointer"
              />
              <span className="w-12 text-right font-mono text-[11px] text-[var(--text-primary)]">
                {splitPercent}%
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[var(--border-strong)] py-10 text-center text-xs text-[var(--text-muted)]">
            Ingest at least one Vault asset to run A/B wipe inspection.
          </div>
        )}
      </section>
    </div>
  )
}
