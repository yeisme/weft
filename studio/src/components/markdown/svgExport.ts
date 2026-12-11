// Small helpers behind the SVG card's "Download" and "Save to Vault" actions.

/** First `<title>` of a sanitized SVG — the diagram's own name — or `null`. */
export function svgTitle(svg: string): string | null {
  const m = /<title(?:\s[^>]*)?>([^<]*)<\/title>/.exec(svg)
  const text = (m?.[1] ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
  return text ? text.slice(0, 80) : null
}

const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?'
const VIEWBOX_RE = new RegExp(`\\sviewBox="\\s*${NUM}[\\s,]+${NUM}[\\s,]+(${NUM})[\\s,]+${NUM}\\s*"`, 'i')

/**
 * The widest an SVG that only declares a `viewBox` should be drawn, in CSS px. Without `width` /
 * `height` an inline `<svg>` stretches to its container, which blows a 24-unit icon up to the whole
 * card. 2× its own coordinate system keeps small graphics at a sensible size (a 12-unit label stays
 * ≤ 24px next to 13.5px prose), while a real diagram (hundreds of units wide) is limited only by the
 * container. `null` means "no cap": the author set an explicit `width`, or there is no usable `viewBox`.
 */
export function svgDisplayCap(svg: string): number | null {
  const root = /^<svg\b[^>]*>/.exec(svg)?.[0]
  if (!root || /\swidth="/.test(root)) return null
  const w = Number(VIEWBOX_RE.exec(root)?.[1])
  return Number.isFinite(w) && w > 0 ? Math.max(120, Math.round(w * 2)) : null
}

/** True when an SVG explicitly paints dark ink strokes/fills that would vanish on dark surfaces. */
export function svgUsesDarkInk(svg: string): boolean {
  return /(?:stroke|fill)\s*=\s*"(?:#(?:0{3}|0{6}|1[0-9a-f]{5}|2[0-9a-f]{5})|black|rgb\(\s*[0-4]?\d\s*,)"/i.test(svg)
}

/** `ai-svg-20261211-200530.svg` — sortable, unique per second, safe on every filesystem. */
export function svgFilename(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const day = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`
  const time = `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  return `ai-svg-${day}-${time}.svg`
}

/** `2026-12-11 20:05` — appended to an untitled asset so repeated saves stay distinguishable. */
export function svgStamp(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}`
}

export function downloadSvgFile(filename: string, svg: string): void {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
