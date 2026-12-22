import { useEffect } from 'react'

const motionMedia = '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)'
const surface = '.weft-magnetic, .weft-card-interactive:has(> .weft-spotlight)'
const clamp = (n: number) => Math.max(0, Math.min(1, n))

/** One pointer and one frame for the whole Studio, including virtual tiles and portalled CTAs. */
export function usePointerMotion(reduced: boolean) {
  useEffect(() => {
    if (reduced || !window.matchMedia) return
    const media = window.matchMedia(motionMedia)
    let active: HTMLElement | null = null
    let frame: number | undefined
    let x = 0
    let y = 0

    function reset() {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = undefined
      if (!active) return
      delete active.dataset.tracking
      for (const name of ['--mouse-x', '--mouse-y', '--pointer-x', '--pointer-y']) {
        active.style.removeProperty(name)
      }
      active = null
    }

    function paint() {
      frame = undefined
      if (!active?.isConnected || active.matches(':disabled, [aria-disabled="true"]')) return reset()
      const rect = active.getBoundingClientRect()
      if (!rect.width || !rect.height) return reset()
      const u = clamp((x - rect.left) / rect.width)
      const v = clamp((y - rect.top) / rect.height)
      const { style } = active
      style.setProperty('--mouse-x', `${(u * rect.width).toFixed(1)}px`)
      style.setProperty('--mouse-y', `${(v * rect.height).toFixed(1)}px`)
      style.setProperty('--pointer-x', (u * 2 - 1).toFixed(3))
      style.setProperty('--pointer-y', (v * 2 - 1).toFixed(3))
      if (!active.dataset.tracking) active.dataset.tracking = 'true'
    }

    function track(event: PointerEvent) {
      if (!media.matches || event.pointerType !== 'mouse' || event.buttons) return reset()
      const next = event.target instanceof Element ? event.target.closest<HTMLElement>(surface) : null
      if (active !== next) reset()
      if (!next) return
      active = next
      x = event.clientX
      y = event.clientY
      frame ??= requestAnimationFrame(paint)
    }

    function leave(event: PointerEvent) {
      if (active && (!(event.relatedTarget instanceof Node) || !active.contains(event.relatedTarget))) reset()
    }

    document.addEventListener('pointermove', track, { passive: true })
    document.addEventListener('pointerout', leave)
    document.addEventListener('pointercancel', reset)
    document.addEventListener('dragstart', reset, true)
    document.addEventListener('scroll', reset, true)
    window.addEventListener('blur', reset)
    media.addEventListener('change', reset)
    return () => {
      document.removeEventListener('pointermove', track)
      document.removeEventListener('pointerout', leave)
      document.removeEventListener('pointercancel', reset)
      document.removeEventListener('dragstart', reset, true)
      document.removeEventListener('scroll', reset, true)
      window.removeEventListener('blur', reset)
      media.removeEventListener('change', reset)
      reset()
    }
  }, [reduced])
}
