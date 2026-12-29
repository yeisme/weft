import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import { frameOwnership } from './canvasArrange'
import { computeBezierBetweenNodes, computeOrthogonalBetweenNodes, effectiveNodeHeight, resolveNoteSwatch, type CanvasEdgeRouting } from './canvasHelpers'
import { meet, placeWords } from './canvasLines'
import { CAPTION } from './canvasLook'

const FONT = "-apple-system, 'PingFang SC', 'Segoe UI', 'Noto Sans SC', sans-serif"

const escapeXml = (raw: string) => raw.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')

function themeColor(name: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

/** `#rgb`, `#rrggbb` or `rgb(r, g, b)` as three numbers from 0 to 1; `null` for anything else. */
function parseColor(raw: string): number[] | null {
  const hex = raw.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
  }
  const rgb = raw.trim().match(/^rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i)
  return rgb ? rgb.slice(1).map((part) => Number(part) / 255) : null
}

/** A little of one colour over another, as one colour. A picture file knows no `color-mix`. */
function mixOver(top: string, base: string, share: number): string {
  const fg = parseColor(top)
  const bg = parseColor(base)
  if (!fg || !bg) return base
  return `#${fg.map((channel, i) => Math.round((channel * share + bg[i] * (1 - share)) * 255).toString(16).padStart(2, '0')).join('')}`
}

const widthOf = (char: string) => (/[\u2e80-\u9fff\uff00-\uffef]/.test(char) ? 1 : /[A-Z@%&mwMW]/.test(char) ? 0.74 : char === ' ' ? 0.28 : 0.54)

/** Breaks text into lines, between characters where the script allows it and between words where not. What is left over ends in an ellipsis. */
export function breakLines(text: string, wide: number, size: number, most: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    let used = 0
    const parts = paragraph.replace(/\s+/g, ' ').trim().match(/[\u2e80-\u9fff\uff00-\uffef]|[^\s\u2e80-\u9fff\uff00-\uffef]+|\s/g) ?? []
    if (parts.length && lines.length >= most) return [...lines.slice(0, -1), `${lines.at(-1)?.replace(/…$/, '')}…`]
    for (const part of parts) {
      const room = [...part].reduce((sum, char) => sum + widthOf(char), 0) * size
      if (used + room > wide && line.trim()) {
        if (lines.length + 1 === most) return [...lines, `${line.trimEnd()}…`]
        lines.push(line.trimEnd())
        line = part === ' ' ? '' : part
        used = part === ' ' ? 0 : room
      } else { line += part; used += room }
    }
    if (line.trim()) lines.push(line.trimEnd())
  }
  return lines
}

/** What a card says, as plain words: its name, how it stands, and what it is about. */
export interface CardWords {
  name: string
  facts?: string
  text?: string
  done?: boolean
  dot?: string
}

export interface CanvasSvgSnapshotInput {
  nodes: readonly CanvasNodeDTO[]
  edges: readonly CanvasEdgeDTO[]
  boardTitle?: string
  edgeRouting?: CanvasEdgeRouting
  /** The pictures themselves as data addresses, by card, so that the file needs nothing else. */
  pictures?: ReadonlyMap<string, string>
  /** What the cards say, by card. A card keeps the name it had when it was put there; the thing behind it may have another by now. */
  says?: ReadonlyMap<string, CardWords>
  /** Who a line ends at, by the id it names, where that is not the card itself. */
  ends?: ReadonlyMap<string, CanvasNodeDTO>
}

/** The board as one picture, set the way it looks on the screen. */
export function buildCanvasSvgSnapshot({ nodes, edges, boardTitle = 'Weft', edgeRouting = 'bezier', pictures, says, ends }: CanvasSvgSnapshotInput): string {
  const ground = themeColor('--bg-canvas', '#ffffff')
  const surface = themeColor('--bg-surface', '#ffffff')
  const ink = themeColor('--ink', '#1c1b19')
  const ink2 = themeColor('--ink-2', '#4c4944')
  const ink3 = themeColor('--ink-3', '#6f6a62')
  const line = themeColor('--line-strong', '#dad7d1')
  const wire = themeColor('--line-control', '#8a857d')
  const words = (lines: readonly string[], x: number, y: number, size: number, leading: number, color: string, weight = 400) =>
    lines.map((text, i) => `<text x="${x}" y="${Math.round(y + i * leading)}" font-family="${escapeXml(FONT)}" font-size="${size}" font-weight="${weight}" fill="${escapeXml(color)}">${escapeXml(text)}</text>`).join('')

  if (nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480"><rect width="800" height="480" fill="${escapeXml(ground)}" />${words([boardTitle], 40, 60, 16, 24, ink, 600)}</svg>`
  }

  const boxes = nodes.map((node) => ({ node, x: node.x, y: node.y, w: node.w || 260, h: effectiveNodeHeight(node) }))
  const air = 48
  const x = Math.floor(Math.min(...boxes.map((box) => box.x)) - air)
  const y = Math.floor(Math.min(...boxes.map((box) => box.y)) - air - 24)
  const w = Math.max(320, Math.ceil(Math.max(...boxes.map((box) => box.x + box.w)) + air - x))
  const h = Math.max(240, Math.ceil(Math.max(...boxes.map((box) => box.y + box.h)) + air - y))
  const byId = ends ?? new Map(nodes.map((node) => [node.id, node]))
  const cards = boxes.filter(({ node }) => node.kind !== 'frame')
  const groups = boxes.filter(({ node }) => node.kind === 'frame')
  const owners = frameOwnership(nodes)

  /** The ground of a group, and what words on it stand on, so that no line runs through them. */
  const groundOf = (group?: CanvasNodeDTO) => {
    if (!group) return ground
    const swatch = resolveNoteSwatch(group.color, group.kind)
    return swatch ? mixOver(swatch.hex, ground, 0.11) : mixOver(ink, ground, 0.04)
  }

  const joined = edges.flatMap((edge) => {
    const source = byId.get(edge.source_node_id)
    const target = byId.get(edge.target_node_id)
    if (!source || !target || source.id === target.id) return []
    return [{ edge, curve: edgeRouting === 'orthogonal' ? computeOrthogonalBetweenNodes(source, target) : computeBezierBetweenNodes(source, target) }]
  })
  const places = placeWords(joined.flatMap(({ edge, curve }) => (edge.label ? [{ id: edge.id, curve, words: edge.label }] : [])), cards)
  const lines = joined.map(({ edge, curve }) => {
    const dashed = edge.style === 'dashed' || edgeRouting === 'dashed' ? ' stroke-dasharray="5 5"' : ''
    const at = places.get(edge.id)
    const said = at ? `<text x="${Math.round(at.x)}" y="${Math.round(at.y + 4)}" text-anchor="${at.anchor}" font-family="${escapeXml(FONT)}" font-size="12" fill="${escapeXml(ink2)}" stroke="${escapeXml(groundOf(groups.find((group) => meet(at.box, group))?.node))}" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${escapeXml(at.words)}</text>` : ''
    return `<path d="${escapeXml(curve.path)}" fill="none" stroke="${escapeXml(edge.color || wire)}" stroke-width="1.5" stroke-linecap="round"${dashed} marker-end="url(#tip)" />${said}`
  })

  const draw = ({ node, w: wide, h: high }: (typeof boxes)[number]) => {
    const id = escapeXml(node.id)
    const swatch = resolveNoteSwatch(node.color, node.kind)
    const said: CardWords = says?.get(node.id) ?? { name: node.title || node.kind, text: node.body_md }
    const picture = pictures?.get(node.id)
    const dot = (at: number, down: number) => (said.dot ? `<circle cx="${at + 4}" cy="${down}" r="4" fill="${escapeXml(said.dot)}" />` : '')
    if (node.kind === 'frame') {
      const left = said.dot ? 38 : 20
      return `<rect width="${wide}" height="${high}" rx="14" fill="${escapeXml(groundOf(node))}" />${dot(20, 25)}${words(breakLines(said.name, wide - left - 20, 15, 1), left, 30, 15, 21, ink, 600)}${node.collapsed ? '' : words(breakLines(said.text ?? '', wide - 40, 13, 1), 20, 50, 13, 20, ink3)}`
    }
    if (!node.collapsed && (picture || node.kind === 'prototype')) {
      const tall = high - CAPTION
      const face = picture ? `<clipPath id="cut-${id}"><rect width="${wide}" height="${tall}" rx="6" /></clipPath><image href="${escapeXml(picture)}" width="${wide}" height="${tall}" preserveAspectRatio="xMidYMid slice" clip-path="url(#cut-${id})" />` : `<rect width="${wide}" height="${tall}" rx="6" fill="${escapeXml(mixOver(ink, ground, 0.05))}" />`
      return `${face}${words(breakLines(said.name, wide, 12, 1), 0, high - 6, 12, 18, ink2)}`
    }
    const pad = swatch && !node.collapsed ? 16 : 0
    const under = pad ? `<rect width="${wide}" height="${high}" rx="6" fill="${escapeXml(mixOver(swatch!.hex, surface, 0.16))}" />`
      : `<rect x="-9" y="-9" width="${wide + 18}" height="${high + 18}" fill="${escapeXml(groundOf(owners.get(node.id)))}" /><path d="M 0 0 H ${wide}" stroke="${escapeXml(line)}" stroke-width="1" />`
    const tick = node.kind === 'task' ? `<circle cx="${pad + 9}" cy="22" r="8.25" fill="${said.done ? escapeXml(ink2) : 'none'}" stroke="${escapeXml(said.done ? ink2 : wire)}" stroke-width="1.5" />` : dot(pad, 22)
    const left = pad + (tick ? (said.dot ? 18 : 28) : 0)
    const room = wide - left - pad
    const name = breakLines(said.name, room, 15, node.collapsed ? 1 : 3)
    const heading = words(name, left, 27, 15, 21, said.done ? wire : ink, 600)
    if (node.collapsed) return `${under}${tick}${heading}`
    const facts = said.facts ? words(breakLines(said.facts, room, 12, 1), left, 26 + name.length * 21, 12, 19, ink3) : ''
    const from = 28 + name.length * 21 + (facts ? 22 : 0)
    const most = Math.floor((high - from - (pad ? 8 : 0)) / 21) + 1
    return `${under}${tick}${heading}${facts}${most > 0 ? words(breakLines(said.text ?? '', room, 13, most), left, from, 13, 21, pad ? ink : ink2) : ''}`
  }
  const lay = (list: typeof boxes) => [...list].sort((a, b) => a.node.z_index - b.node.z_index).map((box) => `<g transform="translate(${box.x}, ${box.y})">${draw(box)}</g>`)

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">
  <title>${escapeXml(boardTitle)}</title>
  <defs><marker id="tip" viewBox="0 0 10 10" refX="8.4" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 2 1.6 L 8.4 5 L 2 8.4" fill="none" stroke="${escapeXml(wire)}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></marker></defs>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(ground)}" />
  ${words([boardTitle], x + 20, y + 28, 13, 20, ink2, 600)}
  ${[...lay(groups), ...lines, ...lay(cards)].join('\n  ')}
</svg>`
}
