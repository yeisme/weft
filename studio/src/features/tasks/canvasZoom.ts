import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM, clampCanvasZoom, type CanvasViewport } from './canvasHelpers'

const STEPS = [CANVAS_MIN_ZOOM, 0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, CANVAS_MAX_ZOOM]

/** The next larger or smaller of a few round sizes. */
export function nextZoom(zoom: number, way: 1 | -1): number {
  const further = STEPS.filter((step) => (way > 0 ? step > zoom + 0.005 : step < zoom - 0.005))
  return (way > 0 ? further[0] : further[further.length - 1]) ?? clampCanvasZoom(zoom)
}

/** Another zoom, with the point (x, y) of the window staying over the same place of the board. `dx, dy` moves that point along. */
export function zoomAt(view: CanvasViewport, zoom: number, x: number, y: number, dx = 0, dy = 0): CanvasViewport {
  const next = clampCanvasZoom(zoom)
  const ratio = next / view.zoom
  return { zoom: next, x: Math.round(x + dx - (x - view.x) * ratio), y: Math.round(y + dy - (y - view.y) * ratio) }
}
