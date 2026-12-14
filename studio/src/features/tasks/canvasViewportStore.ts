import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM, type CanvasViewport } from './canvasHelpers'

/**
 * Per-board viewport memory (#6). Pan + zoom are persisted under a versioned key so the canvas
 * reopens exactly where the creator left it. A new board falls back to `DEFAULT_CANVAS_VIEWPORT`
 * (and then to a computed fit view once its nodes arrive).
 */
export const CANVAS_VIEWPORT_STORAGE_PREFIX = 'weft-canvas-viewport:v1:'

export const DEFAULT_CANVAS_VIEWPORT: CanvasViewport = { x: 64, y: 48, zoom: 1 }

export function canvasViewportStorageKey(boardId: string): string {
  return `${CANVAS_VIEWPORT_STORAGE_PREFIX}${boardId}`
}

function clampZoom(zoom: number): number {
  const rounded = Math.round(zoom * 100) / 100
  return Math.max(CANVAS_MIN_ZOOM, Math.min(CANVAS_MAX_ZOOM, rounded))
}

function coerceViewport(value: unknown): CanvasViewport | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const x = Number(record.x)
  const y = Number(record.y)
  const zoom = Number(record.zoom)
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom)) return null
  return { x: Math.round(x), y: Math.round(y), zoom: clampZoom(zoom) }
}

export function loadCanvasViewport(boardId: string): CanvasViewport | null {
  try {
    if (!boardId || typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(canvasViewportStorageKey(boardId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { v?: number; viewport?: unknown }
    if (parsed?.v !== 1) return null
    return coerceViewport(parsed.viewport)
  } catch {
    return null
  }
}

export function saveCanvasViewport(boardId: string, viewport: CanvasViewport): void {
  try {
    if (!boardId || typeof localStorage === 'undefined') return
    const next = coerceViewport(viewport)
    if (!next) return
    localStorage.setItem(canvasViewportStorageKey(boardId), JSON.stringify({ v: 1, viewport: next }))
  } catch {
    // Storage quota / privacy mode: viewport memory is a nicety, never a hard failure.
  }
}

export function clearCanvasViewport(boardId: string): void {
  try {
    if (!boardId || typeof localStorage === 'undefined') return
    localStorage.removeItem(canvasViewportStorageKey(boardId))
  } catch {
    // Ignore storage errors.
  }
}
