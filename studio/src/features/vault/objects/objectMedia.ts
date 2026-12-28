import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import type { AssetDTO } from '../../../api/types.gen'
import { pictureUrl } from '../media/mediaKind'
import { pictureAspect } from './objectKind'

/** What every tile gets: the file and the height it is drawn at. */
export interface ObjectProps {
  asset: AssetDTO
  height: number
}

/** The smallest stored picture that is sharp at this size on this screen. */
export function objectPicture(asset: AssetDTO, height: number): string {
  const pixels = height * (globalThis.devicePixelRatio || 1) * Math.max(1, pictureAspect(asset))
  return pictureUrl(asset, pixels > 256 ? 'preview1024' : 'thumb256') ?? ''
}

/** Address of an extra view of the file (`facts.views`), or nothing when the file has none. */
export function viewUrl(asset: AssetDTO, view: 'strip' | 'turntable'): string {
  return asset.blob?.facts?.views?.includes(view) ? resolveAssetMediaUrl(asset.id, view) : ''
}

export const cssUrl = (url: string) => `url("${url.replaceAll('"', '%22')}")`
export const vars = (values: Record<`--${string}`, string | number>) => values as CSSProperties

/** Where the pointer is over an object, from 0 to 1 on both axes. Written straight to the element, without a render. */
export function useHoverPosition(apply: (el: HTMLElement, x: number, y: number) => void, leave: (el: HTMLElement) => void) {
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return {
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch') return
      const el = e.currentTarget
      const { clientX, clientY } = e
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => {
        const box = el.getBoundingClientRect()
        if (!box.width || !box.height) return
        apply(el, Math.max(0, Math.min(1, (clientX - box.left) / box.width)), Math.max(0, Math.min(1, (clientY - box.top) / box.height)))
      })
    },
    onPointerLeave: (e: PointerEvent<HTMLElement>) => {
      cancelAnimationFrame(frame.current)
      leave(e.currentTarget)
    },
  }
}

/** Whether the pointer has ever been over the object. Extra pictures are only fetched after that. */
export function useTouched() {
  const [touched, setTouched] = useState(false)
  return { touched, onPointerEnter: () => setTouched(true) }
}
