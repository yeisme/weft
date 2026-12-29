/**
 * How the bench divides its room. It gets the window without the side bar and the panel on the right, so it measures itself
 * instead of asking the window, and what is decided here is pure, so it can be tested without a layout.
 *
 *   ≥ 720px   the picture, and beside it the panel to change it with
 *   below     the panel lies over the picture and is put away again
 */

export type Device = 'desktop' | 'tablet' | 'mobile'
export type PanelPlace = 'beside' | 'over' | 'away'

export const PANEL_BESIDE_MIN = 720
/** The picture never gets less than this while the panel is beside it. */
export const PICTURE_MIN = 380
export const PANEL_WIDTH = { min: 280, max: 480, initial: 320 } as const

const between = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export interface BenchLayout {
  narrow: boolean
  panel: PanelPlace
  panelWidth: number
  panelMax: number
}

/** `wanted` is what somebody asked for; `null` is up to the room there is. A width that is not known counts as plenty. */
export function benchLayout({ width, wanted, playing = false, panelWidth }: { width: number; wanted: boolean | null; playing?: boolean; panelWidth: number }): BenchLayout {
  const known = Number.isFinite(width) && width > 0
  const narrow = known && width < PANEL_BESIDE_MIN
  const open = !playing && (wanted ?? !narrow)
  const panelMax = known && !narrow ? between(width - PICTURE_MIN, PANEL_WIDTH.min, PANEL_WIDTH.max) : PANEL_WIDTH.max
  return { narrow, panel: !open ? 'away' : narrow ? 'over' : 'beside', panelMax, panelWidth: between(panelWidth, PANEL_WIDTH.min, panelMax) }
}

const SIZES: Record<Device, readonly [number, number]> = { desktop: [1024, 768], tablet: [834, 1112], mobile: [390, 844] }

/**
 * A screen is drawn as wide as the thing it is made for, and made small where there is no room for that, so its lines break where
 * they really do. A desktop fills what there is but is never narrower than one. All three are as high as there is room for.
 */
export function fitDevice(device: Device, room: { width: number; height: number }): { width: number; height: number; scale: number } {
  const [w, h] = SIZES[device]
  if (!(room.width > 0) || !(room.height > 0)) return { width: w, height: h, scale: 1 }
  const width = device === 'desktop' ? Math.max(w, Math.round(room.width)) : w
  const scale = Math.min(1, room.width / width)
  const height = Math.round(room.height / scale)
  return { width, height: device === 'desktop' ? height : Math.min(h, height), scale }
}

export const isDevice = (value: unknown): value is Device => typeof value === 'string' && value in SIZES
