/**
 * Zero-dependency sRGB <-> OKLCH / HEX / RGB color conversion and Canvas2D pixel sampling.
 * Shared by Studio Lightbox PixelLoupeTool and Desktop Capsule frozen-frame eyedropper.
 */

export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface OklchColor {
  /** Perceptual lightness in [0, 1]. */
  l: number
  /** Chroma >= 0. */
  c: number
  /** Hue angle in degrees [0, 360). */
  h: number
}

export interface SampledColor {
  rgb: RgbColor
  hex: string
  rgbCss: string
  oklch: OklchColor
  oklchCss: string
  luminance: number
  contrastInk: '#161513' | '#fffefb'
}

export interface OffscreenPixelBuffer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  width: number
  height: number
}

export interface SampledPixelGrid {
  pixels: Uint8ClampedArray
  gridSize: number
  centerX: number
  centerY: number
  color: SampledColor
}

export function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(255, Math.round(value)))
}

/** IEC 61966-2-1 sRGB [0..1] transfer function to linear sRGB. */
export function srgbChannelToLinear(channel01: number): number {
  const c = Math.max(0, Math.min(1, channel01))
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function rgbToHex(r: number, g: number, b: number): string {
  const hex = (n: number) => clampByte(n).toString(16).padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase()
}

export function hexToRgb(hex: string): RgbColor | null {
  const clean = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    }
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    }
  }
  return null
}

/** Converts 8-bit sRGB (0..255) to OKLCH using Björn Ottosson's reference OKLab matrices. */
export function rgbToOklch(r: number, g: number, b: number): OklchColor {
  const lr = srgbChannelToLinear(clampByte(r) / 255)
  const lg = srgbChannelToLinear(clampByte(g) / 255)
  const lb = srgbChannelToLinear(clampByte(b) / 255)

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)

  const L = Math.max(0, Math.min(1, 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s))
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s

  const c = Math.sqrt(a * a + okB * okB)
  if (c < 1e-5) return { l: L, c: 0, h: 0 }
  let h = (Math.atan2(okB, a) * 180) / Math.PI
  if (h < 0) h += 360
  return { l: L, c, h: h >= 359.95 ? 0 : h }
}

export function formatOklch(oklch: OklchColor): string {
  const lPct = (Math.max(0, Math.min(1, oklch.l)) * 100).toFixed(1)
  const chroma = Math.max(0, oklch.c).toFixed(3)
  const hue = oklch.c < 1e-4 ? 0 : Math.round(oklch.h) % 360
  return `oklch(${lPct}% ${chroma} ${hue})`
}

export function formatRgb(rgb: RgbColor): string {
  return `rgb(${clampByte(rgb.r)}, ${clampByte(rgb.g)}, ${clampByte(rgb.b)})`
}

/** WCAG 2.1 relative luminance for 8-bit sRGB. */
export function relativeLuminance(rgb: RgbColor): number {
  const r = srgbChannelToLinear(clampByte(rgb.r) / 255)
  const g = srgbChannelToLinear(clampByte(rgb.g) / 255)
  const b = srgbChannelToLinear(clampByte(rgb.b) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function sampleColorFromRgb(r: number, g: number, b: number): SampledColor {
  const rgb: RgbColor = { r: clampByte(r), g: clampByte(g), b: clampByte(b) }
  const hex = rgbToHex(rgb.r, rgb.g, rgb.b)
  const oklch = rgbToOklch(rgb.r, rgb.g, rgb.b)
  const luminance = relativeLuminance(rgb)
  return {
    rgb,
    hex,
    rgbCss: formatRgb(rgb),
    oklch,
    oklchCss: formatOklch(oklch),
    luminance,
    contrastInk: luminance > 0.36 ? '#161513' : '#fffefb',
  }
}

/** Returns accessible foreground ink (`#161513` or `#fffefb`) for an arbitrary custom hex fill, or `var(--signal-fg)` when unset. */
export function contrastInkForHex(hex: string | null | undefined): string {
  if (!hex) return 'var(--signal-fg)'
  const rgb = hexToRgb(hex)
  if (!rgb) return 'var(--signal-fg)'
  return sampleColorFromRgb(rgb.r, rgb.g, rgb.b).contrastInk
}

/** Draws a same-origin image into an offscreen Canvas2D buffer and probes 1px readability. */
export function createPixelBufferFromImage(
  img: HTMLImageElement | null,
): { buffer: OffscreenPixelBuffer | null; tainted: boolean } {
  if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return { buffer: null, tainted: false }
  }
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { buffer: null, tainted: false }
  try {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    ctx.getImageData(0, 0, 1, 1)
    return { buffer: { canvas, ctx, width: canvas.width, height: canvas.height }, tainted: false }
  } catch {
    return { buffer: null, tainted: true }
  }
}

/** Samples a gridSize x gridSize RGBA window centered at natural pixel (imgX, imgY). */
export function samplePixelGrid(
  buffer: OffscreenPixelBuffer,
  imgX: number,
  imgY: number,
  gridSize = 11,
): SampledPixelGrid | null {
  if (buffer.width <= 0 || buffer.height <= 0) return null
  const half = Math.floor(gridSize / 2)
  const cx = Math.max(0, Math.min(buffer.width - 1, Math.floor(imgX)))
  const cy = Math.max(0, Math.min(buffer.height - 1, Math.floor(imgY)))
  const pixels = new Uint8ClampedArray(gridSize * gridSize * 4)

  const srcLeft = Math.max(0, cx - half)
  const srcTop = Math.max(0, cy - half)
  const sw = Math.min(buffer.width, cx + half + 1) - srcLeft
  const sh = Math.min(buffer.height, cy + half + 1) - srcTop

  if (sw > 0 && sh > 0) {
    try {
      const data = buffer.ctx.getImageData(srcLeft, srcTop, sw, sh).data
      for (let row = 0; row < sh; row += 1) {
        const dstY = srcTop + row - (cy - half)
        for (let col = 0; col < sw; col += 1) {
          const dstX = srcLeft + col - (cx - half)
          const srcIdx = (row * sw + col) * 4
          const dstIdx = (dstY * gridSize + dstX) * 4
          pixels[dstIdx] = data[srcIdx]
          pixels[dstIdx + 1] = data[srcIdx + 1]
          pixels[dstIdx + 2] = data[srcIdx + 2]
          pixels[dstIdx + 3] = data[srcIdx + 3]
        }
      }
    } catch {
      return null
    }
  }

  const centerOffset = (half * gridSize + half) * 4
  const color = sampleColorFromRgb(
    pixels[centerOffset] ?? 0,
    pixels[centerOffset + 1] ?? 0,
    pixels[centerOffset + 2] ?? 0,
  )
  return { pixels, gridSize, centerX: cx, centerY: cy, color }
}

/** Renders an 11x11 (or NxN) crisp pixel grid with center contrast crosshair onto a Canvas2D. */
export function renderLoupeCanvas(
  canvas: HTMLCanvasElement,
  sample: SampledPixelGrid,
  cellSize: number,
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const size = sample.gridSize
  const diameter = size * cellSize
  ctx.clearRect(0, 0, diameter, diameter)
  ctx.imageSmoothingEnabled = false

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const idx = (row * size + col) * 4
      const a = (sample.pixels[idx + 3] ?? 255) / 255
      ctx.fillStyle = `rgba(${sample.pixels[idx] ?? 0}, ${sample.pixels[idx + 1] ?? 0}, ${sample.pixels[idx + 2] ?? 0}, ${a})`
      ctx.fillRect(col * cellSize, row * cellSize, cellSize, cellSize)
    }
  }

  ctx.strokeStyle = 'rgba(128, 128, 128, 0.24)'
  ctx.lineWidth = 1
  for (let i = 1; i < size; i += 1) {
    const pos = i * cellSize + 0.5
    ctx.beginPath()
    ctx.moveTo(pos, 0)
    ctx.lineTo(pos, diameter)
    ctx.moveTo(0, pos)
    ctx.lineTo(diameter, pos)
    ctx.stroke()
  }

  const half = Math.floor(size / 2)
  const cx = half * cellSize
  const cy = half * cellSize
  ctx.strokeStyle = sample.color.contrastInk === '#161513' ? 'rgba(255,254,251,0.9)' : 'rgba(22,21,19,0.9)'
  ctx.lineWidth = 3
  ctx.strokeRect(cx + 0.5, cy + 0.5, cellSize - 1, cellSize - 1)
  ctx.strokeStyle = sample.color.contrastInk
  ctx.lineWidth = 1.5
  ctx.strokeRect(cx + 0.5, cy + 0.5, cellSize - 1, cellSize - 1)
}
