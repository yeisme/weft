import type { CSSProperties } from 'react'
import { useUIStore } from '../../state/ui'

/**
 * Bottom chrome of the docked Quick Look (px): the action bar sits on `EDGE`, the filmstrip above it,
 * and the stages reserve the whole stack as `--lightbox-bottom-clear` so nothing floats over content.
 */
const EDGE = 12
const ACTION_BAR = 36
const FILMSTRIP_GAP = 20
const FILMSTRIP = 68
const STAGE_BREATH = 8
/**
 * Footprint of the idle floating Agent composer from the stage bottom: `bottom-3.5`, the 72px box and
 * the asset-context chip that protrudes ~28px above it (always present in Quick Look, because the
 * viewed asset is the selection), plus a 10px gap. `useDockStack` parks docks above a chip-less bar at
 * `bottom-[68px]`, which would still collide with the chip.
 */
const ABOVE_FLOATING_COMPOSER = 124

export interface LightboxBottomInset {
  actionBottom: number
  filmstripBottom: number
  /** Space the stages keep free at the bottom (0 when there is nothing to clear). */
  clear: number
}

/** The filmstrip renders for a listed asset with at least one sibling (mirrors LightboxFilmstrip). */
export function hasLightboxFilmstrip(count: number, currentIndex: number): boolean {
  return currentIndex >= 0 && count >= 2
}

/** The action bar renders for image zoom or for anyone who may rate / QA (mirrors LightboxActionBar). */
export function hasLightboxActionBar(zoomable: boolean, readOnly: boolean): boolean {
  return zoomable || !readOnly
}

export function lightboxBottomInset(opts: {
  actionBar: boolean
  filmstrip: boolean
  /** The floating composer is on screen (drawer collapsed, or showing Details), so lift above it. */
  aboveComposer: boolean
}): LightboxBottomInset {
  const base = opts.aboveComposer ? ABOVE_FLOATING_COMPOSER : EDGE
  const actionTop = opts.actionBar ? base + ACTION_BAR : base
  const filmstripBottom = opts.actionBar ? actionTop + FILMSTRIP_GAP : base
  const chromeTop = opts.filmstrip ? filmstripBottom + FILMSTRIP : actionTop
  const occupied = opts.actionBar || opts.filmstrip ? chromeTop : opts.aboveComposer ? base : 0
  return { actionBottom: base, filmstripBottom, clear: occupied > 0 ? occupied + STAGE_BREATH : 0 }
}

/**
 * Inline custom properties for the docked lightbox root (undefined on phones, which keep the CSS
 * fallbacks). The floating composer shows whenever the Agent tab of the right drawer is not visible.
 */
export function useLightboxBottomInset(opts: {
  docked: boolean
  actionBar: boolean
  filmstrip: boolean
}): CSSProperties | undefined {
  const aboveComposer = useUIStore(
    (s) =>
      !s.zenMode &&
      !(s.inspectorTab === 'ai' && ((s.rightDrawerMode === 'pinned' && s.inspectorOpen) || s.rightDrawerPeeking)),
  )
  if (!opts.docked) return undefined
  const inset = lightboxBottomInset({ actionBar: opts.actionBar, filmstrip: opts.filmstrip, aboveComposer })
  return {
    '--lightbox-action-bottom': `${inset.actionBottom}px`,
    '--lightbox-filmstrip-bottom': `${inset.filmstripBottom}px`,
    '--lightbox-bottom-clear': `${inset.clear}px`,
  } as CSSProperties
}
