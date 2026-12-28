import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AssetDTO } from '../../api/types.gen'
import { useSpringPointer, type SpringPointerState } from '../../components/ui/useSpringPointer'
import { useI18n } from '../../i18n'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import { useUIStore } from '../../state/ui'
import {
  registerPaperDragOverlay,
  subscribePaperDragSession,
  type PaperDragSession,
} from './DragStackGhost'
import { dragNow } from './dragSession'
import { pictureUrl, resolveAssetMediaKind } from './media/mediaKind'
import './paperDrag.css'

const MAX_VISIBLE_CARDS = 3

/** Folders carry their name, so that the words at the pointer can say what letting go will do. */
const FOLDER = '[data-drop-name]'
const TRASH = '[data-drop-trash]'
const OTHERS = '[data-drop-active="true"], [data-testid="floating-agent-bar"], [data-testid="agent-thread-view"], [data-testid="spatial-canvas"]'

type Landing = { folder?: string; trash?: boolean } | null

/** Where the pointer is: over a folder, over the trash, over another place that takes things (`{}`), or nowhere. */
function landing(target: EventTarget | null): Landing {
  if (!(target instanceof Element)) return null
  if (target.closest(TRASH)) return { trash: true }
  const folder = target.closest<HTMLElement>(FOLDER)?.dataset.dropName
  return folder ? { folder } : target.closest(OTHERS) ? {} : null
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
  const thumbUrl = pictureUrl(asset)
  if (thumbUrl && !failed) {
    return (
      <img
        src={thumbUrl}
        alt=""
        draggable={false}
        onError={() => onFail(asset.id)}
        className="block h-full w-full object-cover"
      />
    )
  }

  return (
    <div className="weft-stack-drag-name">{asset.title || kind}</div>
  )
}

/** What is being dragged: up to three real pictures behind the pointer, and the words for what happens when it is let go. */
export function PaperDragOverlay() {
  const gc = useGalleryCraftT()
  const zh = useI18n().locale === 'zh-CN'
  const storeReducedMotion = useUIStore((s) => s.reducedMotion)
  const [session, setSession] = useState<PaperDragSession | null>(null)
  const [over, setOver] = useState<Landing>(null)
  const [both, setBoth] = useState(false)
  const [failedThumbs, setFailedThumbs] = useState<Record<string, true>>({})
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const unregister = registerPaperDragOverlay()
    const unsubscribe = subscribePaperDragSession((next) => {
      setSession(next)
      if (!next) setOver(null)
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

  const handlePointerTarget = useCallback((target: EventTarget | null) => setOver((was) => {
    const now = landing(target)
    return was?.folder === now?.folder && was?.trash === now?.trash && Boolean(was) === Boolean(now) ? was : now
  }), [])
  // ⌥ can be pressed at any moment while something is in the air.
  useEffect(() => {
    if (!session) return
    const onDragOver = (e: globalThis.DragEvent) => setBoth(e.altKey)
    window.addEventListener('dragover', onDragOver, true)
    return () => window.removeEventListener('dragover', onDragOver, true)
  }, [session])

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
  const trash = Boolean(over?.trash)
  const overTarget = !trash && (session.overTarget || over !== null)
  const now = dragNow()
  const leaves = Boolean(now?.from) && !both
  const verb = now?.kind === 'trashed' ? ['放回到', 'Put back into'] : leaves ? ['移到', 'Move to'] : ['放进', 'Add to']
  const words = over?.folder ? (zh ? `${verb[0]}「${over.folder}」` : `${verb[1]} “${over.folder}”`) : gc('paperDrag.dropReady')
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
      data-over-trash={trash || undefined}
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

        {totalCount > 1 && <span data-testid="paper-drag-count" className="weft-stack-drag-count">{totalCount}</span>}
      </div>
      {overTarget && (
        <span data-testid="paper-drag-drop-ready" className="weft-stack-drag-words">{words}{over?.folder && leaves && <small>{zh ? '⌥ 两边都留' : '⌥ keeps both'}</small>}</span>
      )}
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay
}
