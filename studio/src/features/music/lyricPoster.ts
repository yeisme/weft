import type { AudioTrackDTO } from '../../api/endpoints/audio'
import type { LrcLine } from './lrc'
import { clampAccent, parseHexColor, toHexColor } from './musicTint'
import { givenName } from './trackWords'

/** The poster is set like a printed page: the words large, the cover as a picture, the song's name small at the foot. */
export type PosterLayout = 'cover' | 'words'
export type PosterPaper = 'warm' | 'darkroom'
type Face = 'serif' | 'sans'
/** How wide a run of words is at a size, in the units of the poster. */
export type Measure = (text: string, size: number, face: Face, weight: number) => number

const WIDTH = 1080
const HEIGHT = 1350
const MARGIN = 96
const COLUMN = WIDTH - MARGIN * 2
/** The line above the song's name, and where the words end over it. */
const RULE = 1176
const BOTTOM = RULE - 64
const INKS = {
  warm: { body: '#161513', secondary: '#57534c', signature: '#67615a' },
  darkroom: { body: '#f5f2ea', secondary: '#cac6bd', signature: '#a9a59b' },
}
const SIZES = [96, 84, 74, 66, 58, 52, 46, 40, 36, 32, 28, 24]

const FACES: Record<Face, string> = {
  serif: "ui-serif, 'New York', Georgia, 'Songti SC', 'Noto Serif SC', serif",
  sans: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Noto Sans SC', sans-serif",
}

/** Chinese and Japanese are set square, and a line may end after any of their characters. */
const SQUARE = /[\u2e80-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uff60\uffe0-\uffe6]/
/** May not begin a line. */
const CLOSING = /^[，。、！？；：）】」』》〉”’…·,.!?;:)\]}%～~]/
/** May not end one. */
const OPENING = /[（【「『《〈“‘([{]$/

function escapeXml(raw: string): string {
  return raw
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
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

const imageData = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,/i

export async function fetchCoverAsDataUrl(url?: string, signal?: AbortSignal): Promise<string | null> {
  if (!url) return null
  try {
    if (imageData.test(url)) return url
    const address = new URL(url, window.location.href)
    if (address.origin !== window.location.origin) return null
    const res = await fetch(url, { signal, redirect: 'error' })
    if (!res.ok) return null
    const blob = await res.blob()
    if (!blob.size || !imageData.test('data:' + blob.type + ';base64,')) return null
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onabort = reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

/** Where nothing can be measured: a Chinese character is as wide as it is high, Latin letters are not all alike. */
export const estimateWidth: Measure = (text, size) => {
  let em = 0
  for (const char of text) {
    if (SQUARE.test(char)) em += 1
    else if (/[ijl.,:;'’!| ]/.test(char)) em += 0.3
    else if (/[ftr()[\]\-"“”]/.test(char)) em += 0.4
    else if (/[mwMW@]/.test(char)) em += 0.9
    else if (/[A-Z]/.test(char)) em += 0.7
    else em += 0.56
  }
  return em * size
}

function canvasMeasure(): Measure | null {
  // Where there is no canvas to draw on there is nothing to measure with either.
  if (typeof CanvasRenderingContext2D === 'undefined') return null
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return null
  return (text, size, face, weight) => {
    context.font = `${weight} ${size}px ${FACES[face]}`
    return context.measureText(text).width
  }
}

/** A mark stays with what it closes or opens. */
function glue(parts: readonly string[]): string[] {
  return parts.reduce<string[]>((kept, part) => {
    const last = kept[kept.length - 1]
    if (last !== undefined && (CLOSING.test(part) || OPENING.test(last.trimEnd()))) kept[kept.length - 1] = last + part
    else kept.push(part)
    return kept
  }, [])
}

/**
 * What a line may be broken between: a Latin word with the space after it, or one Chinese character, each together with
 * the punctuation that may not be parted from it.
 */
function pieces(text: string): string[] {
  const parts: string[] = []
  let word = ''
  const end = () => {
    if (word) parts.push(word)
    word = ''
  }
  for (const char of text.trim()) {
    if (/\s/.test(char)) {
      end()
      if (parts.length && !parts[parts.length - 1].endsWith(' ')) parts[parts.length - 1] += ' '
    } else if (SQUARE.test(char)) {
      end()
      parts.push(char)
    } else word += char
  }
  end()
  return glue(parts)
}

function fill(parts: readonly string[], max: number, width: (run: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  for (const part of parts) {
    if (line && width((line + part).trimEnd()) > max) {
      lines.push(line.trimEnd())
      line = ''
    }
    line += part
  }
  if (line) lines.push(line.trimEnd())
  return lines
}

/** Words broken to fit a width. As few lines as it takes, and those about equally long. */
export function breakLines(text: string, max: number, width: (run: string) => number): string[] {
  // A word too long for a line of its own is cut where the line is full.
  const parts = pieces(text).flatMap((part) => {
    if (width(part.trimEnd()) <= max) return [part]
    // Hang a single closing mark at the margin if necessary, but hard-wrap longer runs.
    return glue([...part]).flatMap((group) => {
      const chars = [...group]
      if (width(group.trimEnd()) <= max || (CLOSING.test(chars.at(-1) ?? '') && width(chars.slice(0, -1).join('')) <= max)) return [group]
      return chars
    })
  })
  const lines = fill(parts, max, width)
  if (lines.length < 2) return lines
  let low = max / 2
  let high = max
  for (let step = 0; step < 8; step += 1) {
    const middle = (low + high) / 2
    if (fill(parts, middle, width).length > lines.length) low = middle
    else high = middle
  }
  return fill(parts, high, width)
}

interface Row { text: string; y: number; size: number; face: Face; weight: number; ink: 'body' | 'secondary' }

/** The chosen lines set at one size, from the top down: what one line breaks into stays close, the lines stand apart. */
function setWords(lines: readonly LrcLine[], size: number, measure: Measure): { size: number; height: number; rows: Row[] } {
  const rows: Row[] = []
  let top = 0
  const set = (words: string, face: Face, at: number, weight: number, ink: Row['ink']) => {
    for (const text of breakLines(words, COLUMN, (run) => measure(run, at, face, weight))) {
      const leading = at * (SQUARE.test(text) ? 1.45 : 1.3)
      rows.push({ text, face, size: at, weight, ink, y: Math.round(top + leading / 2 + at * 0.35) })
      top += leading
    }
  }
  lines.forEach((line, index) => {
    if (index) top += size * 0.6
    set(line.text, 'serif', size, 600, 'body')
    if (line.subText) {
      top += size * 0.12
      set(line.subText, 'sans', Math.max(24, Math.round(size * 0.52)), 400, 'secondary')
    }
  })
  return { size, height: Math.ceil(top), rows }
}

/** One line of it, ending in a mark where there is more. */
function shorten(text: string, max: number, width: (run: string) => number): string {
  if (width(text) <= max) return text
  const chars = [...text]
  let low = 0
  let high = chars.length
  while (low < high) {
    const n = Math.ceil((low + high) / 2)
    if (width(chars.slice(0, n).join('') + '…') <= max) low = n
    else high = n - 1
  }
  return chars.slice(0, low).join('').trimEnd() + '…'
}

/** The largest size at which the words fit the room there is. What does not fit even at the smallest ends in a mark. */
function largest(lines: readonly LrcLine[], room: number, measure: Measure) {
  let words = setWords(lines, SIZES[0], measure)
  for (const size of SIZES.slice(1)) {
    if (words.height <= room) return words
    words = setWords(lines, size, measure)
  }
  if (words.height <= room) return words
  const rows = words.rows.filter((row) => row.y + row.size * 0.4 <= room)
  const last = rows[rows.length - 1]
  rows[rows.length - 1] = { ...last, text: shorten(`${last.text}…`, COLUMN, (run) => measure(run, last.size, last.face, last.weight)) }
  return { ...words, height: room, rows }
}

export function buildLyricPosterSvg(params: {
  track: AudioTrackDTO
  lines: readonly LrcLine[]
  coverDataUrl?: string | null
  /** With the cover as a picture over the words, or the words alone. Without a cover there are only the words. */
  layout?: PosterLayout
  paper?: PosterPaper
  measure?: Measure
}): string {
  const { track, coverDataUrl } = params
  const lines = params.lines.slice(0, 4)
  const measure = params.measure ?? canvasMeasure() ?? estimateWidth
  const withCover = coverDataUrl && imageData.test(coverDataUrl) && params.layout !== 'words'
  const ink = INKS[params.paper ?? 'warm']
  const paper = params.paper === 'darkroom' ? '#171716' : mixWithPaper(clampAccent(track.accent_color) ?? '#a8482a', 0.08)

  let words: ReturnType<typeof setWords>
  let top: number
  let picture = ''
  if (withCover) {
    // The words take what they need over the foot, the picture the rest. It gives way before the words get small.
    const room = BOTTOM - MARGIN - 64
    words = largest(lines, room - 480, measure)
    if (words.size < 44) words = largest(lines, room - 360, measure)
    const tall = Math.max(360, Math.min(COLUMN, room - words.height))
    // A picture that nearly fills the column fills it: an edge that almost meets the rule's reads as a mistake.
    const wide = tall > COLUMN * 0.75 ? COLUMN : tall
    top = BOTTOM - words.height
    picture = `<clipPath id="cover"><rect x="${MARGIN}" y="${MARGIN}" width="${wide}" height="${tall}" rx="18" /></clipPath><image href="${escapeXml(coverDataUrl)}" x="${MARGIN}" y="${MARGIN}" width="${wide}" height="${tall}" preserveAspectRatio="xMidYMid slice" clip-path="url(#cover)" />`
  } else {
    const room = BOTTOM - 120
    words = largest(lines, room, measure)
    // A little above the middle, where a page reads best.
    top = 120 + Math.max(0, Math.round((room - words.height) * 0.4))
  }

  const rows = words.rows.map((row) => `<text x="${MARGIN}" y="${top + row.y}" font-family="${FACES[row.face]}" font-size="${row.size}" font-weight="${row.weight}" fill="${ink[row.ink]}">${escapeXml(row.text)}</text>`).join('\n  ')
  const title = shorten(track.title, COLUMN, (run) => measure(run, 32, 'sans', 600))
  const by = shorten([track.artist, track.album].map(givenName).filter(Boolean).join(' · '), COLUMN - 120, (run) => measure(run, 26, 'sans', 400))

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${escapeXml(paper)}" />
  ${picture}
  ${rows}
  <line x1="${MARGIN}" y1="${RULE}" x2="${WIDTH - MARGIN}" y2="${RULE}" stroke="${ink.body}" stroke-opacity="0.22" stroke-width="2" />
  <text x="${MARGIN}" y="1232" font-family="${FACES.sans}" font-size="32" font-weight="600" fill="${ink.body}">${escapeXml(title)}</text>
  <text x="${MARGIN}" y="1276" font-family="${FACES.sans}" font-size="26" fill="${ink.secondary}">${escapeXml(by)}</text>
  <text x="${WIDTH - MARGIN}" y="1276" text-anchor="end" font-family="${FACES.sans}" font-size="24" fill="${ink.signature}">Weft</text>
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
