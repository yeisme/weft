import { useUIStore } from '../../../state/ui'

/** The dropped things fall into the can: from where they were let go to the glyph, getting small on the way. */
export function swallow(x: number, y: number, into: Element | null, assetIds: readonly string[]) {
  const still = useUIStore.getState().reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const goal = into?.getBoundingClientRect()
  if (still || !goal || typeof document.body.animate !== 'function') return
  const prints = assetIds.slice(0, 3).map((id) => document.querySelector<HTMLImageElement>(`[data-testid="asset-tile-${CSS.escape(id)}"] img`)?.currentSrc)
  const dx = goal.left + goal.width / 2 - x
  const dy = goal.top + goal.height * 0.45 - y
  ;(prints.length ? prints : [undefined]).forEach((src, i) => {
    const card = document.createElement('div')
    card.className = 'weft-swallow'
    if (src) card.style.backgroundImage = `url("${CSS.escape(src).replace(/\\([:/?=&.%-])/g, '$1')}")`
    card.style.left = `${x}px`
    card.style.top = `${y}px`
    document.body.append(card)
    const turn = (i - 1) * 7
    card.animate([
      { transform: `translate(-50%, -50%) rotate(${turn}deg)`, opacity: 1 },
      { transform: `translate(calc(-50% + ${dx * 0.7}px), calc(-50% + ${dy * 0.55 - 26}px)) rotate(${turn * 2}deg) scale(.5)`, opacity: 1, offset: 0.6 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${turn * 4}deg) scale(.1)`, opacity: 0.2 },
    ], { duration: 320, delay: i * 45, easing: 'cubic-bezier(.45,.05,.7,.5)', fill: 'backwards' }).finished.finally(() => card.remove())
  })
}
