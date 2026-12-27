import type { AudioTrackDTO } from '../../api/endpoints/audio'
import type { LrcLine } from './lrc'
import { clampAccent, parseHexColor, toHexColor } from './musicTint'
import { givenName } from './trackWords'

function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function mixWithPaper(hex: string, ratio: number): string {
  const rgb = parseHexColor(hex)
  if (!rgb) return '#f6f4ef'
  const paper = [248 / 255, 247 / 255, 243 / 255] as const
  return toHexColor([
    rgb[0] * ratio + paper[0] * (1 - ratio),
    rgb[1] * ratio + paper[1] * (1 - ratio),
    rgb[2] * ratio + paper[2] * (1 - ratio),
  ])
}

export async function fetchCoverAsDataUrl(url?: string): Promise<string | null> {
  if (!url) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

export function buildLyricPosterSvg(params: {
  track: AudioTrackDTO
  lines: readonly LrcLine[]
  coverDataUrl?: string | null
}): string {
  const { track, lines, coverDataUrl } = params
  const accent = clampAccent(track.accent_color) ?? '#a8482a'
  const secondary = clampAccent(track.palette?.[1]) ?? accent
  const bgTop = mixWithPaper(accent, 0.16)
  const bgBottom = mixWithPaper(secondary, 0.1)

  const fontSize = lines.length <= 1 ? 64 : lines.length === 2 ? 56 : lines.length === 3 ? 50 : 46
  const lineGap = Math.round(fontSize * 1.42)
  const startY = 230

  let cursorY = startY
  const lyricElements = lines
    .slice(0, 4)
    .map((line) => {
      const main = `<text x="88" y="${cursorY}" font-family="ui-serif, 'New York', Georgia, 'Songti SC', 'Noto Serif SC', serif" font-size="${fontSize}" font-weight="600" fill="#161513">${escapeXml(line.text)}</text>`
      cursorY += lineGap
      if (line.subText) {
        const sub = `<text x="88" y="${cursorY - Math.round(lineGap * 0.25)}" font-family="-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif" font-size="${Math.round(fontSize * 0.52)}" font-weight="450" fill="#57534c">${escapeXml(line.subText)}</text>`
        cursorY += Math.round(lineGap * 0.72)
        return main + sub
      }
      return main
    })
    .join('')

  const coverBlock = coverDataUrl
    ? `<clipPath id="coverClip"><rect x="88" y="1104" width="136" height="136" rx="22" /></clipPath><image href="${escapeXml(coverDataUrl)}" x="88" y="1104" width="136" height="136" preserveAspectRatio="xMidYMid slice" clip-path="url(#coverClip)" />`
    : `<rect x="88" y="1104" width="136" height="136" rx="22" fill="${escapeXml(accent)}" opacity="0.24" /><text x="156" y="1188" text-anchor="middle" font-size="48" fill="#161513">♫</text>`

  const metaLine = [track.artist, track.album].map(givenName).filter(Boolean).join(' · ')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350" width="1080" height="1350">
  <defs>
    <linearGradient id="posterBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${escapeXml(bgTop)}" />
      <stop offset="100%" stop-color="${escapeXml(bgBottom)}" />
    </linearGradient>
  </defs>
  <rect width="1080" height="1350" fill="url(#posterBg)" />
  <circle cx="900" cy="180" r="260" fill="${escapeXml(accent)}" opacity="0.14" />
  <text x="88" y="146" font-family="ui-serif, Georgia, serif" font-size="72" fill="${escapeXml(accent)}" opacity="0.7">“</text>
  ${lyricElements}
  <line x1="88" y1="1044" x2="992" y2="1044" stroke="#161513" stroke-opacity="0.12" stroke-width="2" />
  ${coverBlock}
  <text x="256" y="1162" font-family="-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif" font-size="34" font-weight="600" fill="#161513">${escapeXml(track.title)}</text>
  <text x="256" y="1210" font-family="-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif" font-size="26" fill="#57534c">${escapeXml(metaLine)}</text>
  <text x="992" y="1210" text-anchor="end" font-family="ui-monospace, monospace" font-size="22" font-weight="600" letter-spacing="3" fill="#6b665e">WEFT</text>
</svg>`
}

export async function renderPosterPngBlob(
  svgMarkup: string,
  width = 1080,
  height = 1350,
): Promise<Blob> {
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Failed to render poster SVG'))
      el.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable')
    ctx.drawImage(img, 0, 0, width, height)
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!png) throw new Error('PNG encoding failed')
    return png
  } finally {
    URL.revokeObjectURL(url)
  }
}
