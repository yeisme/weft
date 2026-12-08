import { create } from 'zustand'
import { useUIStore, type CardScale } from './ui'

export const TILE_SIZE_MIN = 120
export const TILE_SIZE_MAX = 420
export const TILE_SIZE_DEFAULT = 236
export const TILE_SIZE_STORAGE_KEY = 'weft-tile-size-px'

export type TileDensity = 'compact' | 'standard' | 'hero'

export function clampTileSizePx(px: number): number {
  if (!Number.isFinite(px)) return TILE_SIZE_DEFAULT
  return Math.max(TILE_SIZE_MIN, Math.min(TILE_SIZE_MAX, Math.round(px)))
}

export function getTileDensity(tileSizePx: number): TileDensity {
  if (tileSizePx < 168) return 'compact'
  if (tileSizePx > 290) return 'hero'
  return 'standard'
}

export function tileSizeToCardScale(tileSizePx: number): CardScale {
  const density = getTileDensity(tileSizePx)
  if (density === 'compact') return 'sm'
  if (density === 'hero') return 'lg'
  return 'md'
}

function loadInitialTileSizePx(): number {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(TILE_SIZE_STORAGE_KEY)
      if (saved !== null) {
        const parsed = Number(saved)
        if (Number.isFinite(parsed) && parsed >= TILE_SIZE_MIN && parsed <= TILE_SIZE_MAX) {
          return Math.round(parsed)
        }
      }
    }
  } catch {
    // Ignore storage quota or sandbox errors.
  }
  return TILE_SIZE_DEFAULT
}

function persistTileSizePx(px: number): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TILE_SIZE_STORAGE_KEY, String(px))
    }
  } catch {
    // Ignore storage quota or sandbox errors.
  }
}

export interface LibraryZoomState {
  tileSizePx: number
  setTileSizePx: (px: number) => void
  stepZoom: (delta: number) => void
  resetZoom: () => void
}

export const useLibraryZoomStore = create<LibraryZoomState>((set, get) => ({
  tileSizePx: loadInitialTileSizePx(),

  setTileSizePx: (px) => {
    const clamped = clampTileSizePx(px)
    persistTileSizePx(clamped)
    const nextScale = tileSizeToCardScale(clamped)
    if (useUIStore.getState().cardScale !== nextScale) {
      useUIStore.getState().setCardScale(nextScale)
    }
    set({ tileSizePx: clamped })
  },

  stepZoom: (delta) => {
    const next = clampTileSizePx(get().tileSizePx + delta)
    persistTileSizePx(next)
    const nextScale = tileSizeToCardScale(next)
    if (useUIStore.getState().cardScale !== nextScale) {
      useUIStore.getState().setCardScale(nextScale)
    }
    set({ tileSizePx: next })
  },

  resetZoom: () => {
    persistTileSizePx(TILE_SIZE_DEFAULT)
    if (useUIStore.getState().cardScale !== 'md') {
      useUIStore.getState().setCardScale('md')
    }
    set({ tileSizePx: TILE_SIZE_DEFAULT })
  },
}))
