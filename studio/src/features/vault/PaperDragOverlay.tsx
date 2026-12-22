import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { useSpringPointer, type SpringPointerState } from '../../components/ui/useSpringPointer'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import { useUIStore } from '../../state/ui'
import {
  registerPaperDragOverlay,
  subscribePaperDragSession,
  type PaperDragSession,
} from './DragStackGhost'
import { resolveAssetMediaKind } from './media/mediaKind'
import './paperDrag.css'

const MAX_VISIBLE_CARDS = 3

const DROP_TARGET_SELECTOR = [
  '[data-drop-active="true"]',
  '[data-testid^="folder-card-"]',
  '[data-testid^="left-rail-folder-"]',
  '[data-testid="floating-agent-bar"]',
  '[data-testid="agent-thread-view"]',
  '[data-testid="spatial-canvas"]',
].join(', ')

function isDropTargetElement(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(DROP_TARGET_SELECTOR))
}

function PaperCardThumb({
  asset,
  failed,
  onFail,
}: {
  asset: AssetDTO
  failed: boolean
  onFail: (id: string) => void
}) {
  const kind = resolveAssetMediaKind(asset)
  const isVisual = kind === 'image' || kind === 'video'
  if (isVisual && !failed) {
    return (
      <img
        src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
        alt=""
        draggable={false}
        onError={() => onFail(asset.id)}
        className="block h-full w-full object-cover"
      />
    )
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[var(--bg-well)] px-2 text-center">
      <span className="truncate text-[length:var(--text-title)] leading-none font-semibold text-[var(--ink)]">
        {(asset.title || asset.id || '?').slice(0, 1).toUpperCase()}
      </span>
      <span className="max-w-full truncate text-[length:var(--text-micro)] leading-[var(--leading-micro)] font-semibold uppercase tracking-[0.06em] text-[var(--ink-2)]">
        {asset.title || kind}
      </span>
    </div>
  )
}

/**
 * Tactile Paper Stack overlay: renders up to 3 layered real thumbnails following the pointer
 * with velocity-damped spring tilt (±12deg max), tightening neatly over valid drop targets.
 */
export function PaperDragOverlay() {
  const gc = useGalleryCraftT()
  const storeReducedMotion = useUIStore((s) => s.reducedMotion)
  const [session, setSession] = useState<PaperDragSession | null>(null)
  const [hoverTarget, setHoverTarget] = useState(false)
  const [failedThumbs, setFailedThumbs] = useState<Record<string, true>>({})
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const unregister = registerPaperDragOverlay()
    const unsubscribe = subscribePaperDragSession((next) => {
      setSession(next)
      if (!next) setHoverTarget(false)
    })
    return () => {
      unsubscribe()
      unregister()
    }
  }, [])

  const reducedMotion =
    storeReducedMotion ||
    (typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))

  const handleFrame = useCallback((sample: SpringPointerState) => {
    const node = rootRef.current
    if (!node) return
    node.style.setProperty('--paper-x', `${Math.round(sample.x * 10) / 10}px`)
    node.style.setProperty('--paper-y', `${Math.round(sample.y * 10) / 10}px`)
    node.style.setProperty('--paper-tilt', `${Math.round(sample.tiltDeg * 100) / 100}deg`)
    node.style.setProperty('--paper-lag-x', `${Math.round(sample.lagX * 10) / 10}px`)
    node.style.setProperty('--paper-lag-y', `${Math.round(sample.lagY * 10) / 10}px`)
  }, [])

  const handlePointerTarget = useCallback((target: EventTarget | null) => {
    setHoverTarget(isDropTargetElement(target))
  }, [])

  useSpringPointer({
    active: Boolean(session),
    initialX: session?.startX ?? 0,
    initialY: session?.startY ?? 0,
    reducedMotion,
    onFrame: handleFrame,
    onPointerTarget: handlePointerTarget,
  })

  if (!session || session.assets.length === 0) return null

  const totalCount = session.assets.length
  const visibleCards = session.assets.slice(0, MAX_VISIBLE_CARDS)
  const overTarget = session.overTarget || hoverTarget
  const ariaLabel =
    totalCount === 1
      ? gc('paperDrag.draggingOne')
      : gc('paperDrag.draggingMany', { count: totalCount })

  const overlay = (
    <div
      ref={rootRef}
      role="status"
      aria-label={ariaLabel}
      data-testid="paper-drag-overlay"
      data-over-target={overTarget ? 'true' : undefined}
      data-reduced-motion={reducedMotion ? 'true' : undefined}
      style={
        {
          '--paper-x': `${session.startX}px`,
          '--paper-y': `${session.startY}px`,
          '--paper-tilt': '0deg',
          '--paper-lag-x': '0px',
          '--paper-lag-y': '0px',
        } as React.CSSProperties
      }
      className="weft-stack-drag-root"
    >
      <div className="weft-stack-drag-stack">
        {[...visibleCards].reverse().map((asset, revIdx) => {
          const depth = visibleCards.length - 1 - revIdx
          return (
            <div
              key={asset.id}
              data-testid={`paper-drag-card-${depth}`}
              data-stack-depth={depth}
              className="weft-stack-drag-card"
            >
              <PaperCardThumb
                asset={asset}
                failed={Boolean(failedThumbs[asset.id])}
                onFail={(id) => setFailedThumbs((prev) => (prev[id] ? prev : { ...prev, [id]: true }))}
              />
            </div>
          )
        })}

        <span
          data-testid="paper-drag-count"
          className="absolute -top-2 -right-2 z-10 inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-[var(--ink)] px-1.5 font-mono text-[length:var(--text-meta)] leading-none font-semibold tabular-nums text-[var(--accent-fg)] shadow-[var(--shadow-card)]"
        >
          {totalCount}
        </span>

        {overTarget && (
          <span
            data-testid="paper-drag-drop-ready"
            className="absolute -bottom-6 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--signal)] px-2 py-0.5 text-[length:var(--text-micro)] leading-[var(--leading-micro)] font-semibold text-[var(--signal-fg)] shadow-[var(--shadow-card)]"
          >
            {gc('paperDrag.dropReady')}
          </span>
        )}
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay
}
