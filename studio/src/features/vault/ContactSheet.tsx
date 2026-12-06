import { useMemo, useRef, useState } from 'react'
import { Check, Columns2, Grid3X3, X } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetViewID, QAStatus } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import {
  CANONICAL_SLOTS,
  CANONICAL_VIEWS,
  getQaLabel,
  getSlotLabel,
  getViewLabel,
} from './vaultConstants'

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

export function ContactSheet({ assets, readOnly = false, onQuickQA }: ContactSheetProps) {
  const { locale, t } = useI18n()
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

  const assetsById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])

  const slotOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: '', label: t('vault.allSlots') },
      ...CANONICAL_SLOTS.map((s) => ({ value: s.id, label: getSlotLabel(s.id, locale) })),
    ],
    [locale, t],
  )

  const assetOptions = useMemo<CustomSelectOption[]>(
    () => assets.map((a) => ({ value: a.id, label: a.title || a.id })),
    [assets],
  )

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
    <div className="flex flex-col gap-6">
      {/* 6-View CSS Grid Contact Sheet */}
      <section className="weft-card rounded-3xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Grid3X3 className="h-4 w-4 text-[var(--text-muted)]" />
              {t('contact.title')}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{t('contact.subtitle')}</p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--text-muted)]">{t('contact.slotFilter')}</span>
            <CustomSelect
              variant="compact"
              value={slotFilter}
              options={slotOptions}
              onChange={setSlotFilter}
              ariaLabel={t('contact.slotFilter')}
              className="w-40"
            />
          </div>
        </div>

        <div
          data-testid="contact-sheet-grid"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {CANONICAL_VIEWS.map((view) => {
            const overrideId = viewOverrides[view.id]
            const cellAsset =
              (overrideId ? assetsById.get(overrideId) : undefined) ??
              filteredAssets.find((a) => a.view_id === view.id)
            const viewLabel = getViewLabel(view.id, locale)
            const cellOptions: CustomSelectOption[] = [
              { value: '', label: t('contact.autoView', { view: viewLabel }) },
              ...filteredAssets.map((a) => ({ value: a.id, label: a.title || a.id })),
            ]

            return (
              <div
                key={view.id}
                data-testid={`contact-view-${view.id}`}
                className="flex flex-col overflow-hidden rounded-2xl bg-[var(--bg-canvas)]"
              >
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {viewLabel}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--text-muted)]">{view.id}</div>
                  </div>
                  {cellAsset ? (
                    <Badge tone={qaBadgeTone(cellAsset.qa_status)}>
                      {getQaLabel(cellAsset.qa_status, locale)}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">{t('contact.missing')}</Badge>
                  )}
                </div>

                <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-[var(--bg-panel)]/65">
                  {cellAsset ? (
                    <img
                      src={resolveAssetMediaUrl(cellAsset.id, 'preview1024')}
                      alt={`${viewLabel} — ${cellAsset.title || cellAsset.id}`}
                      className="h-full w-full object-contain p-2"
                    />
                  ) : (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {t('contact.noRender', { view: viewLabel })}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <CustomSelect
                    variant="compact"
                    placement="top"
                    value={cellAsset?.id ?? ''}
                    options={cellOptions}
                    ariaLabel={`Select asset for ${view.id}`}
                    onChange={(val) =>
                      setViewOverrides((prev) => ({
                        ...prev,
                        [view.id]: val || undefined,
                      }))
                    }
                    className="min-w-0 flex-1"
                  />

                  {cellAsset && onQuickQA && !readOnly && (
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => void onQuickQA(cellAsset, 'approved')}
                        title={t('vault.qaApproved')}
                        className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
                          cellAsset.qa_status === 'approved'
                            ? 'bg-[var(--emerald)] text-[#090a0c]'
                            : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onQuickQA(cellAsset, 'rejected')}
                        title={t('vault.qaRejected')}
                        className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
                          cellAsset.qa_status === 'rejected'
                            ? 'bg-[var(--danger)] text-[#090a0c]'
                            : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Pure CSS clip-path A/B Wipe Comparison */}
      <section className="weft-card rounded-3xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Columns2 className="h-4 w-4 text-[var(--text-muted)]" />
              {t('contact.abTitle')}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{t('contact.abSubtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold text-[var(--info)]">A</span>
              <CustomSelect
                variant="compact"
                value={effectiveLeftId}
                options={assetOptions}
                onChange={setLeftId}
                ariaLabel="Asset A for wipe comparison"
                className="w-44"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold text-[var(--amber)]">B</span>
              <CustomSelect
                variant="compact"
                value={effectiveRightId}
                options={assetOptions}
                onChange={setRightId}
                ariaLabel="Asset B for wipe comparison"
                className="w-44"
              />
            </div>
          </div>
        </div>

        {leftAsset && rightAsset ? (
          <div className="space-y-3.5">
            <div
              ref={wipeFrameRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId)
                updateSplitFromPointer(e.clientX)
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) updateSplitFromPointer(e.clientX)
              }}
              className="weft-checkerboard relative mx-auto aspect-[16/9] max-h-[460px] w-full max-w-4xl select-none overflow-hidden rounded-2xl cursor-ew-resize"
            >
              <img
                src={resolveAssetMediaUrl(rightAsset.id, 'preview1024')}
                alt={`Asset B: ${rightAsset.title || rightAsset.id}`}
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain p-3"
              />

              <div
                data-testid="ab-wipe-layer-a"
                style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                className="weft-checkerboard pointer-events-none absolute inset-0"
              >
                <img
                  src={resolveAssetMediaUrl(leftAsset.id, 'preview1024')}
                  alt={`Asset A: ${leftAsset.title || leftAsset.id}`}
                  draggable={false}
                  className="h-full w-full object-contain p-3"
                />
              </div>

              <div
                style={{ left: `${splitPercent}%` }}
                className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[var(--accent)] shadow-[0_0_12px_rgba(0,0,0,0.85)]"
              >
                <div className="weft-glass absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-mono text-xs font-bold text-[var(--text-primary)] shadow-lg">
                  ↔
                </div>
              </div>

              <div className="pointer-events-none absolute left-3.5 top-3.5">
                <Badge tone="info" className="backdrop-blur-md">
                  A · {leftAsset.title || leftAsset.id}
                </Badge>
              </div>
              <div className="pointer-events-none absolute right-3.5 top-3.5">
                <Badge tone="amber" className="backdrop-blur-md">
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
                aria-label={t('contact.abSliderLabel')}
                onChange={(e) => setSplitPercent(Number(e.target.value))}
                className="h-1.5 flex-1 accent-[var(--accent)] cursor-pointer"
              />
              <span className="w-12 text-right font-mono text-[11px] text-[var(--text-primary)] tabular-nums">
                {splitPercent}%
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] py-12 text-center text-xs text-[var(--text-muted)]">
            {t('contact.abEmpty')}
          </div>
        )}
      </section>
    </div>
  )
}
