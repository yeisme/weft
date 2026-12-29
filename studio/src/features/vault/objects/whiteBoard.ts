import { useEffect, useRef } from 'react'
import { useUIStore } from '../../../state/ui'

/** A mostly white, opaque sheet. Leave translucent artwork, pale colours and photographs alone. */
export function whiteBoard(pixels: Uint8ClampedArray): boolean {
  let white = 0
  let sum = 0
  const count = pixels.length / 4
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b, a] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]]
    if (a < 245) continue
    if (Math.min(r, g, b) >= 244 && Math.max(r, g, b) - Math.min(r, g, b) <= 9) white++
    sum += (r + g + b) / 3
  }
  return count > 0 && white >= count * 0.7 && sum >= count * 224
}

const SIDE = 16
const measured = new WeakMap<HTMLImageElement, string>()
let sampler: CanvasRenderingContext2D | null = null

function measure(image: HTMLImageElement) {
  if (!image.complete || !image.naturalWidth || !image.currentSrc || measured.get(image) === image.currentSrc) return
  measured.set(image, image.currentSrc)
  image.removeAttribute('data-white-board')
  try {
    if (new URL(image.currentSrc).origin !== location.origin) return
    if (!sampler) {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = SIDE
      sampler = canvas.getContext('2d', { willReadFrequently: true })
    }
    if (!sampler) return
    sampler.clearRect(0, 0, SIDE, SIDE)
    sampler.drawImage(image, 0, 0, SIDE, SIDE)
    image.toggleAttribute('data-white-board', whiteBoard(sampler.getImageData(0, 0, SIDE, SIDE).data))
  } catch {
    // If a preview cannot be sampled, display its original colours.
    sampler = null
  }
}

/** Only wall thumbnails need sampling. Reuse loaded previews on theme changes, with no second fetch. */
export function useWhiteBoard() {
  const dark = useUIStore((s) => s.theme === 'dark' || s.theme === 'midnight')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const tile = ref.current
    if (!dark || !tile) return
    const selector = '.obj-face img'
    const loaded = (event: Event) => {
      if (event.target instanceof HTMLImageElement && event.target.matches(selector)) measure(event.target)
    }
    tile.addEventListener('load', loaded, true)
    tile.querySelectorAll<HTMLImageElement>(selector).forEach(measure)
    return () => tile.removeEventListener('load', loaded, true)
  }, [dark])
  return ref
}
