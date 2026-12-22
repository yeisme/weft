// Weft Clipper 2.5 — Page Eyedropper (Chromium EyeDropper API + Canvas pixel sampler fallback),
// exact sRGB <-> OKLCH / HEX / RGB conversions (matching Studio colorSpace.ts),
// and 1-click Color Swatch Spark payload builder.

export function clampByte(value) {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(255, Math.round(value)))
}

export function srgbChannelToLinear(channel01) {
  const c = Math.max(0, Math.min(1, Number(channel01 || 0)))
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function rgbToHexString(r, g, b) {
  const toHex = (n) => clampByte(n).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase()
}

export function parseHexColor(raw) {
  const clean = String(raw || '').trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16)
    const g = parseInt(clean[1] + clean[1], 16)
    const b = parseInt(clean[2] + clean[2], 16)
    return { r, g, b, hex: rgbToHexString(r, g, b) }
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    return { r, g, b, hex: rgbToHexString(r, g, b) }
  }
  return null
}

/**
 * Exact Björn Ottosson sRGB -> OKLCH conversion matching Weft Studio's colorSpace.ts.
 */
export function rgbToOklch(r, g, b) {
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

export function hexToOklch(hex) {
  const parsed = parseHexColor(hex)
  if (!parsed) return null
  return rgbToOklch(parsed.r, parsed.g, parsed.b)
}

export function formatOklch(oklch) {
  const lPct = (Math.max(0, Math.min(1, Number(oklch?.l || 0))) * 100).toFixed(1)
  const chroma = Math.max(0, Number(oklch?.c || 0)).toFixed(3)
  const hue = Number(oklch?.c || 0) < 1e-4 ? 0 : Math.round(Number(oklch?.h || 0)) % 360
  return `oklch(${lPct}% ${chroma} ${hue})`
}

export function formatRgb(r, g, b) {
  return `rgb(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)})`
}

export function relativeLuminanceRgb(r, g, b) {
  return (
    0.2126 * srgbChannelToLinear(clampByte(r) / 255) +
    0.7152 * srgbChannelToLinear(clampByte(g) / 255) +
    0.0722 * srgbChannelToLinear(clampByte(b) / 255)
  )
}

export function buildColorSample(input) {
  let rgb = null
  if (typeof input === 'string') {
    rgb = parseHexColor(input)
  } else if (input && typeof input === 'object' && 'r' in input && 'g' in input && 'b' in input) {
    rgb = { r: clampByte(input.r), g: clampByte(input.g), b: clampByte(input.b) }
  }
  if (!rgb) return null

  const hex = rgbToHexString(rgb.r, rgb.g, rgb.b)
  const oklch = rgbToOklch(rgb.r, rgb.g, rgb.b)
  const luminance = relativeLuminanceRgb(rgb.r, rgb.g, rgb.b)
  const contrastInk = luminance > 0.36 ? '#161513' : '#FFFEFB'

  return {
    hex,
    rgb: { r: rgb.r, g: rgb.g, b: rgb.b },
    rgbCss: formatRgb(rgb.r, rgb.g, rgb.b),
    oklch,
    oklchCss: formatOklch(oklch),
    luminance,
    contrastInk,
  }
}

/**
 * Pure pixel lookup from an RGBA buffer (ImageData-compatible `{ data, width, height }`)
 * for canvas fallback eyedropper testing & runtime.
 */
export function samplePixelFromImageData(imageData, cssX, cssY, dpr = 1, viewport = null) {
  if (!imageData || !imageData.data || !imageData.width || !imageData.height) return null
  const scaleX = viewport?.width > 0 ? imageData.width / Number(viewport.width) : dpr || 1
  const scaleY = viewport?.height > 0 ? imageData.height / Number(viewport.height) : dpr || 1

  const px = Math.max(0, Math.min(imageData.width - 1, Math.floor(Number(cssX || 0) * scaleX)))
  const py = Math.max(0, Math.min(imageData.height - 1, Math.floor(Number(cssY || 0) * scaleY)))
  const idx = (py * imageData.width + px) * 4
  const r = imageData.data[idx]
  const g = imageData.data[idx + 1]
  const b = imageData.data[idx + 2]
  return buildColorSample({ r, g, b })
}

export function buildColorSwatchSparkPayload(sampleInput, pageContext = {}) {
  const sample = sampleInput?.hex && sampleInput?.oklchCss ? sampleInput : buildColorSample(sampleInput)
  if (!sample) throw new Error('Invalid color sample')

  const pageTitle = String(pageContext.pageTitle || '').trim()
  const pageUrl = String(pageContext.pageUrl || '').trim()
  const title = pageTitle ? `Color Swatch ${sample.hex} — ${pageTitle.slice(0, 42)}` : `Color Swatch ${sample.hex}`

  const lines = [
    `# ${sample.hex}`,
    '',
    `- **HEX**: \`${sample.hex}\``,
    `- **OKLCH**: \`${sample.oklchCss}\``,
    `- **RGB**: \`${sample.rgbCss}\``,
  ]
  if (pageTitle || pageUrl) {
    lines.push(`- **Source**: ${pageUrl ? `[${pageTitle || pageUrl}](${pageUrl})` : pageTitle}`)
  }

  return {
    title,
    content: lines.join('\n'),
    kind: 'thought',
    source_type: 'web',
    tool_name: 'weft-clipper',
    tags: ['clipper', 'color', 'swatch'],
    sourceUrl: pageUrl,
    note: `${sample.hex} · ${sample.oklchCss}`,
  }
}

/**
 * Picks a color in Chromium using the native EyeDropper API when available.
 */
export async function pickColorNativeEyeDropper(eyeDropperCtor = globalThis.EyeDropper) {
  if (typeof eyeDropperCtor !== 'function') {
    return { supported: false, ok: false, sample: null }
  }
  try {
    const picker = new eyeDropperCtor()
    const res = await picker.open()
    const sample = buildColorSample(res?.sRGBHex || '')
    return { supported: true, ok: Boolean(sample), sample, method: 'eyedropper' }
  } catch (err) {
    const cancelled = err?.name === 'AbortError'
    return { supported: true, ok: false, cancelled, error: err, sample: null }
  }
}

/**
 * Self-contained in-page Canvas fallback eyedropper overlay (used when window.EyeDropper is absent).
 * Receives a captured visible-tab PNG data URL, draws it onto an offscreen canvas, and lets the user
 * hover with a crisp live hex badge and click to sample exact pixel color.
 * IMPORTANT: Must not reference any outer variables/imports!
 */
export function startCanvasEyedropperInPage(screenshotDataUrl, labels = {}) {
  const EXISTING_ID = 'weft-clipper-eyedropper-host'
  const prev = document.getElementById(EXISTING_ID)
  if (prev) prev.remove()

  const hintText = labels.hint || 'Click anywhere to sample color · Esc to cancel'
  const host = document.createElement('div')
  host.id = EXISTING_ID
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;'
  const shadow = host.attachShadow({ mode: 'open' })

  const style = document.createElement('style')
  style.textContent = `
    .layer {
      position: fixed;
      inset: 0;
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
      pointer-events: none;
    }
    .loupe {
      position: fixed;
      display: none;
      align-items: center;
      gap: 7px;
      padding: 5px 9px 5px 6px;
      border-radius: 9999px;
      background: rgba(22, 21, 19, 0.92);
      color: #fffefb;
      border: 1px solid rgba(255, 254, 251, 0.2);
      font: 600 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
      box-shadow: 0 6px 20px rgba(22, 21, 19, 0.28);
      pointer-events: none;
    }
    .swatch {
      width: 14px;
      height: 14px;
      border-radius: 9999px;
      border: 1px solid rgba(255, 254, 251, 0.4);
    }
  `

  const layer = document.createElement('div')
  layer.className = 'layer'
  const hint = document.createElement('div')
  hint.className = 'hint'
  hint.textContent = hintText
  const loupe = document.createElement('div')
  loupe.className = 'loupe'
  const swatch = document.createElement('span')
  swatch.className = 'swatch'
  const hexText = document.createElement('span')
  loupe.appendChild(swatch)
  loupe.appendChild(hexText)

  shadow.appendChild(style)
  shadow.appendChild(layer)
  shadow.appendChild(loupe)
  shadow.appendChild(hint)
  ;(document.documentElement || document.body).appendChild(host)

  const img = new Image()
  let canvas = null
  let ctx = null
  let currentHex = ''

  function toHex(r, g, b) {
    const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
    return `#${h(r)}${h(g)}${h(b)}`.toUpperCase()
  }

  function sampleAt(clientX, clientY) {
    if (!ctx || !canvas) return ''
    const scaleX = canvas.width / Math.max(1, window.innerWidth)
    const scaleY = canvas.height / Math.max(1, window.innerHeight)
    const px = Math.max(0, Math.min(canvas.width - 1, Math.floor(clientX * scaleX)))
    const py = Math.max(0, Math.min(canvas.height - 1, Math.floor(clientY * scaleY)))
    const d = ctx.getImageData(px, py, 1, 1).data
    return toHex(d[0], d[1], d[2])
  }

  function cleanup() {
    window.removeEventListener('keydown', onKeyDown, true)
    host.remove()
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') {
      ev.preventDefault()
      cleanup()
    }
  }

  img.onload = () => {
    canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx?.drawImage(img, 0, 0)
  }
  img.src = screenshotDataUrl

  layer.addEventListener('pointermove', (ev) => {
    const hex = sampleAt(ev.clientX, ev.clientY)
    if (!hex) return
    currentHex = hex
    swatch.style.backgroundColor = hex
    hexText.textContent = hex
    loupe.style.display = 'inline-flex'
    loupe.style.left = `${Math.min(window.innerWidth - 110, ev.clientX + 14)}px`
    loupe.style.top = `${Math.max(10, ev.clientY - 34)}px`
  })

  layer.addEventListener('click', (ev) => {
    ev.preventDefault()
    const hex = sampleAt(ev.clientX, ev.clientY) || currentHex
    cleanup()
    if (!hex) return
    void navigator.clipboard?.writeText(hex).catch(() => {})
    void chrome.runtime.sendMessage({
      type: 'weft:color-picked',
      payload: {
        hex,
        method: 'canvas',
        pageUrl: location.href,
        pageTitle: document.title,
      },
    })
  })

  window.addEventListener('keydown', onKeyDown, true)
  return { ok: true }
}
