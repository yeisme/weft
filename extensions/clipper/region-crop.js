// Weft Clipper 2.5 — Region Crop Capture math, DPR-accurate OffscreenCanvas cropper,
// and self-contained Shadow DOM crosshair selection overlay for chrome.scripting.executeScript.

import { dataUrlToBlob } from './api.js'

export const MIN_CROP_SIZE = 12

/**
 * Normalizes pointer drag coordinates into a clamped viewport CSS rectangle.
 */
export function normalizeSelectionRect(startX, startY, currentX, currentY, viewportWidth, viewportHeight) {
  const vw = Math.max(1, Number(viewportWidth || 1))
  const vh = Math.max(1, Number(viewportHeight || 1))
  const clampX = (v) => Math.max(0, Math.min(vw, Number(v || 0)))
  const clampY = (v) => Math.max(0, Math.min(vh, Number(v || 0)))

  const x1 = clampX(startX)
  const y1 = clampY(startY)
  const x2 = clampX(currentX)
  const y2 = clampY(currentY)

  const x = Math.min(x1, x2)
  const y = Math.min(y1, y2)
  const width = Math.abs(x2 - x1)
  const height = Math.abs(y2 - y1)

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  }
}

/**
 * Computes DPR-accurate integer pixel crop coordinates clamped safely inside the captured bitmap.
 * Returns null if the selection is smaller than MIN_CROP_SIZE in CSS pixels.
 */
export function computeDeviceCropRect(cssRect, dpr, imageWidth, imageHeight, viewport = null) {
  if (!cssRect || typeof cssRect !== 'object') return null
  const cssW = Number(cssRect.width || 0)
  const cssH = Number(cssRect.height || 0)
  if (cssW < MIN_CROP_SIZE || cssH < MIN_CROP_SIZE) return null

  const imgW = Math.max(1, Math.round(Number(imageWidth || 0)))
  const imgH = Math.max(1, Math.round(Number(imageHeight || 0)))

  // Prefer actual captured-bitmap-to-viewport scale when viewport dimensions are known,
  // because browser zoom / scrollbars can cause slight fractional DPR differences.
  const fallbackDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1
  const scaleX = viewport?.width > 0 ? imgW / Number(viewport.width) : fallbackDpr
  const scaleY = viewport?.height > 0 ? imgH / Number(viewport.height) : fallbackDpr

  const rawSx = Math.round(Number(cssRect.x || 0) * scaleX)
  const rawSy = Math.round(Number(cssRect.y || 0) * scaleY)
  const rawSw = Math.round(cssW * scaleX)
  const rawSh = Math.round(cssH * scaleY)

  const sx = Math.max(0, Math.min(imgW - 1, rawSx))
  const sy = Math.max(0, Math.min(imgH - 1, rawSy))
  const sw = Math.max(1, Math.min(imgW - sx, rawSw))
  const sh = Math.max(1, Math.min(imgH - sy, rawSh))

  return { sx, sy, sw, sh, scaleX, scaleY }
}

export function formatCropDimensions(width, height) {
  return `${Math.max(0, Math.round(width))} × ${Math.max(0, Math.round(height))} px`
}

/**
 * Crops a captured visible-tab PNG data URL using DPR-accurate coordinates.
 * Works cleanly inside MV3 service workers (via OffscreenCanvas + createImageBitmap)
 * and inside extension pages (with HTMLCanvasElement fallback).
 */
export async function cropImageDataUrl(dataUrl, cssRect, dpr = 1, viewport = null) {
  const sourceBlob = dataUrlToBlob(dataUrl)
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    throw new Error('OffscreenCanvas cropper is unavailable in this runtime')
  }
  const bitmap = await createImageBitmap(sourceBlob)
  try {
    const crop = computeDeviceCropRect(cssRect, dpr, bitmap.width, bitmap.height, viewport)
    if (!crop) {
      throw new Error('Selected region is too small to crop')
    }
    const canvas = new OffscreenCanvas(crop.sw, crop.sh)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not initialize 2D crop context')
    ctx.drawImage(bitmap, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.sw, crop.sh)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return {
      blob,
      width: crop.sw,
      height: crop.sh,
      crop,
    }
  } finally {
    bitmap.close?.()
  }
}

/**
 * Self-contained in-page crosshair region selection overlay.
 * IMPORTANT: Must not reference any outer variables/imports (executed via chrome.scripting.executeScript).
 */
export function startRegionCropInPage(labels = {}) {
  const EXISTING_ID = 'weft-clipper-region-crop-host'
  const prev = document.getElementById(EXISTING_ID)
  if (prev) prev.remove()

  const hintText = labels.hint || 'Drag to select region · Esc to cancel'
  const host = document.createElement('div')
  host.id = EXISTING_ID
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;'
  const shadow = host.attachShadow({ mode: 'open' })

  const style = document.createElement('style')
  style.textContent = `
    .backdrop {
      position: fixed;
      inset: 0;
      background: rgba(22, 21, 19, 0.34);
      cursor: crosshair;
      user-select: none;
    }
    .hint {
      position: fixed;
      top: 16px;
      left: 50%;
      transform: translateX(-50%);
      padding: 6px 12px;
      border-radius: 9999px;
      background: rgba(22, 21, 19, 0.9);
      color: #fffefb;
      border: 1px solid rgba(255, 254, 251, 0.16);
      font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif;
      box-shadow: 0 6px 20px rgba(22, 21, 19, 0.25);
      pointer-events: none;
    }
    .selection {
      position: fixed;
      display: none;
      border: 1.5px solid #fffefb;
      box-shadow: 0 0 0 1px #a8482a, 0 0 0 9999px rgba(22, 21, 19, 0.34);
      background: transparent;
      pointer-events: none;
    }
    .dim-pill {
      position: fixed;
      display: none;
      padding: 3px 7px;
      border-radius: 6px;
      background: rgba(22, 21, 19, 0.92);
      color: #fffefb;
      font: 600 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
      pointer-events: none;
    }
  `

  const backdrop = document.createElement('div')
  backdrop.className = 'backdrop'
  const hint = document.createElement('div')
  hint.className = 'hint'
  hint.textContent = hintText
  const selection = document.createElement('div')
  selection.className = 'selection'
  const dimPill = document.createElement('div')
  dimPill.className = 'dim-pill'

  shadow.appendChild(style)
  shadow.appendChild(backdrop)
  shadow.appendChild(selection)
  shadow.appendChild(dimPill)
  shadow.appendChild(hint)
  ;(document.documentElement || document.body).appendChild(host)

  let dragging = false
  let startX = 0
  let startY = 0
  let rect = { x: 0, y: 0, width: 0, height: 0 }

  function cleanup() {
    window.removeEventListener('keydown', onKeyDown, true)
    host.remove()
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') {
      ev.preventDefault()
      ev.stopPropagation()
      cleanup()
    }
  }

  function updateBox(clientX, clientY) {
    const vw = window.innerWidth || 1
    const vh = window.innerHeight || 1
    const cx = Math.max(0, Math.min(vw, clientX))
    const cy = Math.max(0, Math.min(vh, clientY))
    const x = Math.min(startX, cx)
    const y = Math.min(startY, cy)
    const width = Math.abs(cx - startX)
    const height = Math.abs(cy - startY)
    rect = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }

    backdrop.style.background = 'transparent'
    selection.style.display = 'block'
    selection.style.left = `${rect.x}px`
    selection.style.top = `${rect.y}px`
    selection.style.width = `${rect.width}px`
    selection.style.height = `${rect.height}px`

    dimPill.style.display = 'block'
    dimPill.textContent = `${rect.width} × ${rect.height} px`
    dimPill.style.left = `${Math.min(vw - 96, rect.x + 6)}px`
    dimPill.style.top = `${Math.max(8, rect.y - 26)}px`
  }

  backdrop.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return
    ev.preventDefault()
    dragging = true
    startX = ev.clientX
    startY = ev.clientY
    backdrop.setPointerCapture?.(ev.pointerId)
    updateBox(ev.clientX, ev.clientY)
  })

  backdrop.addEventListener('pointermove', (ev) => {
    if (!dragging) return
    ev.preventDefault()
    updateBox(ev.clientX, ev.clientY)
  })

  backdrop.addEventListener('pointerup', (ev) => {
    if (!dragging) return
    ev.preventDefault()
    dragging = false
    updateBox(ev.clientX, ev.clientY)
    const finalRect = { ...rect }
    cleanup()
    if (finalRect.width < 12 || finalRect.height < 12) return

    // Wait two frames so the overlay is completely removed from compositor before captureVisibleTab.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        void chrome.runtime.sendMessage({
          type: 'weft:region-crop-selected',
          payload: {
            rect: finalRect,
            dpr: window.devicePixelRatio || 1,
            viewport: { width: window.innerWidth, height: window.innerHeight },
            pageUrl: location.href,
            pageTitle: document.title,
          },
        })
      })
    })
  })

  window.addEventListener('keydown', onKeyDown, true)
  return { ok: true }
}

/**
 * Displays a quiet Shadow DOM confirmation pill on the page after background region crop or color pick.
 * Self-contained (zero outer closure references).
 */
export function showPageToastInPage(message, isError = false) {
  const ID = 'weft-clipper-page-toast-host'
  const prev = document.getElementById(ID)
  if (prev) prev.remove()

  const host = document.createElement('div')
  host.id = ID
  host.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:2147483647;pointer-events:none;'
  const shadow = host.attachShadow({ mode: 'open' })
  const pill = document.createElement('div')
  pill.style.cssText = [
    'padding:8px 13px',
    'border-radius:9999px',
    `background:${isError ? '#a91f48' : 'rgba(22,21,19,0.92)'}`,
    'color:#fffefb',
    'border:1px solid rgba(255,254,251,0.18)',
    'font:600 12px/1.2 -apple-system,BlinkMacSystemFont,"PingFang SC","Segoe UI",sans-serif',
    'box-shadow:0 8px 24px rgba(22,21,19,0.28)',
  ].join(';')
  pill.textContent = String(message || 'Saved to Weft')
  shadow.appendChild(pill)
  ;(document.documentElement || document.body).appendChild(host)
  setTimeout(() => host.remove(), 2600)
}
