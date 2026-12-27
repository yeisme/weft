import { useEffect, type RefObject } from 'react'

const KEYS = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] } as const
/** Whoever has one of these open means it, and not the page behind it. */
const BUSY = '[data-popover-open="true"], [role="menu"], [aria-modal="true"]'

/** The nearest one in that direction. What lies straight ahead wins over what is close by but to the side. */
export function nextTo(items: readonly HTMLElement[], from: HTMLElement, key: keyof typeof KEYS): HTMLElement | undefined {
  const [dx, dy] = KEYS[key]
  const box = from.getBoundingClientRect()
  let best: HTMLElement | undefined
  let least = Infinity
  for (const item of items) {
    if (item === from) continue
    const to = item.getBoundingClientRect()
    const ahead = dx ? (to.left - box.left) * dx : (to.top - box.top) * dy
    if (ahead < 1) continue
    const aside = dx ? Math.abs(to.top - box.top) : Math.max(0, to.left - box.right, box.left - to.right)
    const far = ahead + aside * 4
    if (far < least) { least = far; best = item }
  }
  return best
}

/** The arrow keys go from one `[data-stop]` to the next, in lists as well as on boards. The first press takes the first one. */
export function useArrowFocus(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.key in KEYS) || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      const root = ref.current
      const now = document.activeElement as HTMLElement | null
      if (!root || !now || document.querySelector(BUSY)) return
      const idle = now === document.body || now.id === 'content'
      const stop = now.closest<HTMLElement>('[data-stop]')
      if (!idle && (!stop || !root.contains(stop) || now !== stop)) return
      const stops = [...root.querySelectorAll<HTMLElement>('[data-stop]')]
      const next = stop ? nextTo(stops, stop, e.key as keyof typeof KEYS) : stops[0]
      if (!next) return
      e.preventDefault()
      next.focus({ preventScroll: true })
      next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ref])
}
