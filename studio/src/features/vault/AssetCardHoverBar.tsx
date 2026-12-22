import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowRightCircle, Check, Link2, Maximize2, Sparkles, Star } from 'lucide-react'
import { formatWeftAssetRef } from '../../api/endpoints/vault'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useUIStore } from '../../state/ui'

export const ASSET_STAGE_FLOW: readonly AssetStage[] = [
  'spark',
  'curated',
  'building',
  'realized',
  'monetized',
]

export function getNextAssetStage(stage: AssetStage): AssetStage | null {
  const idx = ASSET_STAGE_FLOW.indexOf(stage)
  if (idx < 0 || idx >= ASSET_STAGE_FLOW.length - 1) return null
  return ASSET_STAGE_FLOW[idx + 1] ?? null
}

export interface AssetCardHoverBarProps {
  asset: AssetDTO
  readOnly?: boolean
  aboveFooter?: boolean
  onOpen: () => void
  onQuickRate?: (asset: AssetDTO, rating: number) => void
  onAdvanceStage?: (asset: AssetDTO, nextStage: AssetStage) => void
}

const STARS = [1, 2, 3, 4, 5] as const

function starFromClientX(clientX: number, el: Element | null): number | null {
  if (!el) return null
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return null
  const ratio = (clientX - rect.left) / rect.width
  return Math.max(1, Math.min(STARS.length, Math.ceil(ratio * STARS.length)))
}

function isStarButton(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-hover-star]'))
}

export function AssetCardHoverBar({
  asset,
  readOnly = false,
  aboveFooter = false,
  onOpen,
  onQuickRate,
  onAdvanceStage,
}: AssetCardHoverBarProps) {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  const [rateOpen, setRateOpen] = useState(false)
  const [hoverStar, setHoverStar] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const nextStage = getNextAssetStage(asset.stage)
  const nextStageLabel = nextStage ? t(`stage.${nextStage}` as const) : null
  const canRate = !readOnly && Boolean(onQuickRate)
  const canAdvance = !readOnly && Boolean(nextStage && onAdvanceStage)

  const commitRating = (value: number) => {
    onQuickRate?.(asset, value === asset.rating ? 0 : value)
    setRateOpen(false)
    setHoverStar(null)
  }

  const handleCopyRef = (e: MouseEvent) => {
    e.stopPropagation()
    const ref = formatWeftAssetRef(asset.id)
    void host.copyText(ref).then(
      () => {
        setCopied(true)
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
        copyTimerRef.current = setTimeout(() => setCopied(false), 1400)
        useUIStore.getState().pushToast({ tone: 'success', title: lct('hover.refCopied', { ref }) })
      },
      () => useUIStore.getState().pushToast({ tone: 'error', title: t('common.actionFailed') }),
    )
  }

  const handleSendToAgent = (e: MouseEvent) => {
    e.stopPropagation()
    useUIStore.getState().sendAssetToAgent(asset.id)
  }

  const iconBtnClass =
    'flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] active:scale-[0.95] disabled:pointer-events-none disabled:opacity-35 cursor-pointer'

  return (
    <div
      data-testid={`asset-hover-bar-${asset.id}`}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onMouseLeave={() => {
        setRateOpen(false)
        setHoverStar(null)
      }}
      className={`weft-tile-commands absolute right-2.5 z-20 flex items-end gap-1 ${aboveFooter ? 'bottom-12 flex-col-reverse' : 'top-2.5 flex-col'} transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] ${
        rateOpen
          ? 'opacity-100 pointer-events-auto'
          : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100'
      }`}
    >
      <div className="weft-card-tools flex items-center gap-0.5 rounded-full p-0.5">
        {/* 1. Quick Look */}
        <button
          type="button"
          data-testid={`hover-quicklook-${asset.id}`}
          title={lct('hover.quickLook')}
          aria-label={lct('hover.quickLook')}
          onClick={(e) => {
            e.stopPropagation()
            onOpen()
          }}
          className={iconBtnClass}
        >
          <Maximize2 className="h-3 w-3" />
        </button>

        {/* 2. 1–5 star scrub trigger (#15): press and slide across the stars, release to save */}
        <button
          type="button"
          data-testid={`hover-rate-${asset.id}`}
          title={lct('hover.rate')}
          aria-label={lct('hover.rate')}
          aria-expanded={rateOpen}
          disabled={!canRate}
          onMouseEnter={() => {
            if (canRate) setRateOpen(true)
          }}
          onClick={(e) => {
            e.stopPropagation()
            if (canRate) setRateOpen((open) => !open)
          }}
          className={`${iconBtnClass} ${asset.rating > 0 ? 'text-[var(--star)]' : ''}`}
        >
          <Star className={`h-3 w-3 ${asset.rating > 0 ? 'fill-current' : ''}`} />
        </button>

        {/* 3. Advance Lifecycle Stage */}
        <button
          type="button"
          data-testid={`hover-advance-${asset.id}`}
          title={
            nextStageLabel
              ? lct('hover.advanceStage', { stage: nextStageLabel })
              : lct('hover.stageFinal')
          }
          aria-label={
            nextStageLabel
              ? lct('hover.advanceStage', { stage: nextStageLabel })
              : lct('hover.stageFinal')
          }
          disabled={!canAdvance}
          onClick={(e) => {
            e.stopPropagation()
            if (nextStage && onAdvanceStage) onAdvanceStage(asset, nextStage)
          }}
          className={iconBtnClass}
        >
          <ArrowRightCircle className="h-3 w-3" />
        </button>

        {/* 4. Send to Agent */}
        <button
          type="button"
          data-testid={`hover-agent-${asset.id}`}
          title={lct('hover.sendToAgent')}
          aria-label={lct('hover.sendToAgent')}
          onClick={handleSendToAgent}
          className={iconBtnClass}
        >
          <Sparkles className="h-3 w-3" />
        </button>

        {/* 5. Copy weft:// Ref */}
        <button
          type="button"
          data-testid={`hover-copy-ref-${asset.id}`}
          title={lct('hover.copyRef')}
          aria-label={lct('hover.copyRef')}
          onClick={handleCopyRef}
          className={`${iconBtnClass} ${copied ? 'text-[var(--ok)]' : ''}`}
        >
          {copied ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
        </button>
      </div>

      {/* Inline 1–5 star scrubber. Pressing inside it must not start a tile drag. */}
      {rateOpen && canRate && (
        <div
          ref={pickerRef}
          data-testid={`hover-rate-picker-${asset.id}`}
          data-weft-no-drag
          role="group"
          aria-label={lct('hover.rate')}
          className="weft-card-tools flex touch-none items-center gap-0.5 rounded-full px-1.5 py-1"
          onPointerMove={(e) => setHoverStar(starFromClientX(e.clientX, pickerRef.current))}
          onPointerUp={(e) => {
            // A press-drag-release commits the star under the pointer; a plain click is handled
            // by the star button's own onClick so the rating is never written twice.
            if (isStarButton(e.target)) return
            const star = starFromClientX(e.clientX, pickerRef.current)
            if (star !== null) commitRating(star)
          }}
          onMouseLeave={() => setHoverStar(null)}
        >
          {STARS.map((star) => {
            const active = (hoverStar ?? asset.rating) >= star
            const label =
              star === asset.rating ? lct('hover.clearRating') : lct('hover.rateStars', { rating: star })
            return (
              <button
                key={star}
                type="button"
                data-hover-star
                aria-pressed={active}
                data-testid={`hover-rate-star-${asset.id}-${star}`}
                title={label}
                aria-label={label}
                onMouseEnter={() => setHoverStar(star)}
                onFocus={() => setHoverStar(star)}
                onKeyDown={(e) => {
                  const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                  if (!delta) return
                  e.preventDefault()
                  const next = Math.max(1, Math.min(STARS.length, star + delta))
                  setHoverStar(next)
                  pickerRef.current
                    ?.querySelector<HTMLButtonElement>(`[data-testid="hover-rate-star-${asset.id}-${next}"]`)
                    ?.focus()
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  commitRating(star)
                }}
                className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:scale-110 active:scale-95 motion-reduce:transition-none ${
                  active ? 'text-[var(--star)]' : 'text-[var(--ink-3)]'
                }`}
              >
                <Star className={`h-3.5 w-3.5 transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] ${active ? 'scale-110 fill-current' : ''}`} />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
