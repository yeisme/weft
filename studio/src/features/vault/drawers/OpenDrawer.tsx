import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { LayoutGrid, Undo2 } from 'lucide-react'
import type { AssetDTO, CollectionDTO } from '../../../api/types.gen'
import { useI18nStore } from '../../../i18n'
import { useAssetPages } from '../../../state/assetLists'
import { useUIStore } from '../../../state/ui'
import { objectPicture, vars } from '../objects/objectMedia'
import { objectText } from '../objects/objectKind'
import { useSpring } from './spring'

/** Size of the drawer in its own space. The scene is scaled to fit the stage. */
const WIDTH = 476
const FRONT = 132
const CARD = 290
const GAP = 35
/** Cards that are drawn around the one you look at. */
const BEHIND = 12
const AHEAD = 2
/** From how far above you look into the drawer, in degrees. */
const LOOK = 37

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

export interface OpenDrawerProps {
  folder: CollectionDTO
  /** Where the closed drawer sits, relative to the stage. The scene starts and ends there. */
  slot: { left: number; top: number; width: number; height: number }
  /** How far a drag had already pulled it out when it was let go. */
  from: number
  onClosed: () => void
  onOpenAsset: (asset: AssetDTO) => void
  onSpread: () => void
}

/**
 * A drawer of the cabinet, pulled out. You look down into it from the front: index cards stand in a row, and moving along
 * them tips the ones in front forward, as fingers do in a card catalogue.
 */
export function OpenDrawer({ folder, slot, from, onClosed, onOpenAsset, onSpread }: OpenDrawerProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const still = useUIStore((s) => s.reducedMotion) || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  const stage = useRef<HTMLDivElement>(null)
  const scene = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const closing = useRef(false)

  const { items: cards, total, hasMore, loadAhead } = useAssetPages(useMemo(() => ({ collection_id: folder.id, sort: 'newest' as const }), [folder.id]))
  // The next cards are there before you reach them.
  const nearEnd = hasMore && at > cards.length - 40
  useEffect(() => { if (nearEnd) loadAhead() })
  const first = clamp(at - AHEAD, 0, Math.max(0, cards.length - 1))
  const shown = cards.slice(first, first + AHEAD + BEHIND + 1)

  // The card you look at is lifted a little and turned towards you. The ones after it stand behind it, head line above head
  // line. The ones before it sink into the drawer, cut off where they pass the floor.
  const place = useCallback((focus: number) => {
    for (const el of row.current?.children ?? []) {
      const card = el as HTMLElement
      const off = Number(card.dataset.at) - focus
      const past = clamp(-off, 0, 1)
      const near = Math.max(0, 1 - Math.abs(off))
      const lift = near * near * (3 - 2 * near)
      const y = past * 205 - lift * 22 * (1 - past)
      const z = -26 - Math.max(0, off) * GAP
      const lean = off >= 0 ? mix(9, 14, lift) : mix(14, 3, past)
      card.style.transform = `translate3d(0, ${y}px, ${z}px) rotateX(${lean}deg)`
      card.style.clipPath = past > 0 ? `inset(-9px -9px ${Math.max(0, y)}px)` : ''
      card.style.opacity = String(past >= 1 ? 0 : clamp((BEHIND + 0.5 - off) * 0.5, 0, 1))
    }
  }, [])
  const riffle = useSpring(useCallback((focus: number) => {
    place(focus)
    setAt(clamp(Math.round(focus), 0, Math.max(0, cards.length - 1)))
  }, [cards.length, place]), still)
  // Cards that have just been drawn have no place yet.
  useLayoutEffect(() => { place(riffle.at) }, [place, riffle, shown])

  // From the slot in the cabinet, seen straight on, to the middle of the stage, seen from above.
  const drawScene = useCallback((open: number) => {
    const el = scene.current
    const box = stage.current?.getBoundingClientRect()
    if (!el || !box) return
    const fit = Math.min(1.24, (box.width - 48) / WIDTH, (box.height - 118) / 590)
    const x = mix(slot.left + slot.width / 2, box.width / 2, open)
    const y = mix(slot.top + slot.height / 2, box.height - 70 - FRONT * 0.5 * fit, open)
    el.style.transform = `translate3d(${x - WIDTH / 2}px, ${y - FRONT / 2}px, 0) scale(${mix(slot.width / WIDTH, fit, open)}, ${mix(slot.height / FRONT, fit, open)}) rotateX(${-LOOK * open}deg)`
    stage.current?.style.setProperty('--open', String(clamp(open, 0, 1)))
    if (closing.current && open < 0.012) onClosed()
  }, [onClosed, slot.height, slot.left, slot.top, slot.width])
  const pull = useSpring(drawScene, still)

  useLayoutEffect(() => {
    pull.jump(from)
    pull.go(1)
    stage.current?.focus({ preventScroll: true })
    // Only the first time: later renders must not start the movement again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const again = () => pull.jump(pull.target)
    window.addEventListener('resize', again)
    return () => window.removeEventListener('resize', again)
  }, [pull])

  const close = () => { closing.current = true; riffle.go(0); pull.go(0) }
  const go = (to: number) => riffle.go(clamp(to, 0, Math.max(0, cards.length - 1)))

  // A wheel has no idea where a card ends, so it adds up until one is reached.
  const wheel = useRef(0)
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      wheel.current += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
      const steps = Math.trunc(wheel.current / 34)
      if (!steps) return
      wheel.current -= steps * 34
      riffle.go(clamp(Math.round(riffle.target) + steps, 0, Math.max(0, cards.length - 1)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [cards.length, riffle])

  const drag = useRef<{ y: number; focus: number; moved: boolean } | null>(null)
  const pointer = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => { drag.current = { y: e.clientY, focus: riffle.target, moved: false } },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const d = drag.current
      if (!d) return
      const by = e.clientY - d.y
      if (!d.moved && Math.abs(by) < 5) return
      if (!d.moved) { d.moved = true; e.currentTarget.setPointerCapture?.(e.pointerId) }
      go(d.focus + by / 21)
    },
    onPointerUp: () => { if (drag.current?.moved) go(Math.round(riffle.target)); setTimeout(() => { drag.current = null }) },
    onPointerCancel: () => { drag.current = null },
  }
  const pick = (i: number) => {
    if (drag.current?.moved) return
    if (i === Math.round(riffle.target)) onOpenAsset(cards[i])
    else go(i)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 8, PageDown: -8 }[e.key]
    if (step) go(Math.round(riffle.target) + step)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(cards.length - 1)
    else if (e.key === 'Escape') close()
    else if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && cards[at]) onOpenAsset(cards[at])
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const now = cards[at]
  return (
    <div ref={stage} className="cab-stage" role="dialog" aria-label={folder.name} tabIndex={-1} onKeyDown={onKeyDown}>
      <button type="button" className="cab-back" aria-label={zh ? '推回抽屉' : 'Push the drawer back'} onClick={close} tabIndex={-1} />
      <div ref={scene} className="cab-scene" style={vars({ '--w': `${WIDTH}px`, '--front': `${FRONT}px`, '--deep': `${GAP * BEHIND + 24}px`, '--card': `${CARD}px`, '--paint': folder.color || 'var(--cabinet)' })}>
        <i className="cab-floor" /><i className="cab-rear" /><i className="cab-side" data-side="left" /><i className="cab-side" data-side="right" />
        <div ref={row} className="cab-cards" role="listbox" aria-label={folder.name} aria-activedescendant={now && `cab-card-${now.id}`} {...pointer}>
          {shown.map((asset, i) => (
            <DrawerCard key={asset.id} asset={asset} at={first + i} focused={first + i === at} onPick={() => pick(first + i)} />
          ))}
        </div>
        <div className="cab-front" data-open="true"><i className="cab-rim" /><DrawerLabel folder={folder} count={cards.length ? total : folder.item_count} /></div>
      </div>
      <div className="cab-hand">
        <p aria-live="polite"><b>{now?.title ?? folder.name}</b><span>{cards.length ? `${at + 1} / ${total}` : zh ? '空抽屉' : 'Empty drawer'}</span></p>
        <button type="button" onClick={onSpread}><LayoutGrid className="h-3.5 w-3.5" />{zh ? '铺到墙上' : 'Spread out'}</button>
        <button type="button" onClick={close}><Undo2 className="h-3.5 w-3.5" />{zh ? '推回去' : 'Push back'}</button>
      </div>
    </div>
  )
}

/** One index card: the name on the head line, below it the thing or its first words. */
function DrawerCard({ asset, at, focused, onPick }: { asset: AssetDTO; at: number; focused: boolean; onPick: () => void }) {
  const picture = objectPicture(asset, CARD)
  return (
    <div id={`cab-card-${asset.id}`} role="option" aria-selected={focused} aria-label={asset.title} className="cab-card" data-at={at} data-focused={focused || undefined} onClick={onPick}>
      <header><b>{asset.title}</b><span>{asset.created_at.slice(0, 10).replaceAll('-', '.')}</span></header>
      {picture ? <img src={picture} alt="" draggable={false} decoding="async" /> : <p>{objectText(asset).replace(/^[#>\-*\s]+/gm, '') || asset.original_name}</p>}
    </div>
  )
}

export function DrawerLabel({ folder, count }: { folder: CollectionDTO; count: number }) {
  return (
    <>
      <span className="cab-label"><b>{folder.name}</b><i>{count}</i></span>
      <span className="cab-pull" />
    </>
  )
}
