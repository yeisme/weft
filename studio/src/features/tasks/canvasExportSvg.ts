import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import {
  computeBezierBetweenNodes,
  computeOrthogonalBetweenNodes,
  effectiveNodeHeight,
  type CanvasEdgeRouting,
} from './canvasHelpers'

function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function resolveThemeColor(varName: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback
  const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim()
  return val || fallback
}

const NOTE_FILL_FALLBACK: Record<string, string> = {
  cream: '#FAF6E8',
  sage: '#EEF4EC',
  mist: '#EDF3F8',
  clay: '#F8EFEA',
}

export interface CanvasSvgSnapshotInput {
  nodes: readonly CanvasNodeDTO[]
  edges: readonly CanvasEdgeDTO[]
  boardTitle?: string
  edgeRouting?: CanvasEdgeRouting
}

/**
 * Serialize visible canvas nodes and edges into a crisp standalone SVG snapshot
 * preserving theme paper & ink colors.
 */
export function buildCanvasSvgSnapshot({
  nodes,
  edges,
  boardTitle = 'Weft Canvas',
  edgeRouting = 'bezier',
}: CanvasSvgSnapshotInput): string {
  const bgCanvas = resolveThemeColor('--bg-canvas', '#F7F5F0')
  const bgSurface = resolveThemeColor('--bg-surface', '#FFFFFF')
  const ink = resolveThemeColor('--ink', '#1C1B18')
  const ink2 = resolveThemeColor('--ink-2', '#5B574E')
  const line = resolveThemeColor('--line-strong', '#D6D1C4')

  if (nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">
  <rect width="800" height="480" fill="${escapeXml(bgCanvas)}" />
  <text x="40" y="60" font-family="system-ui, sans-serif" font-size="16" font-weight="600" fill="${escapeXml(ink)}">${escapeXml(boardTitle)}</text>
</svg>`
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const n of nodes) {
    const w = n.w || 260
    const h = effectiveNodeHeight(n)
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + w)
    maxY = Math.max(maxY, n.y + h)
  }

  const pad = 48
  const vbX = Math.floor(minX - pad)
  const vbY = Math.floor(minY - pad - 24)
  const vbW = Math.max(320, Math.ceil(maxX - minX + pad * 2))
  const vbH = Math.max(240, Math.ceil(maxY - minY + pad * 2 + 24))

  const nodesById = new Map(nodes.map((n) => [n.id, n]))

  const edgeSvg = edges
    .map((edge) => {
      const s = nodesById.get(edge.source_node_id)
      const t = nodesById.get(edge.target_node_id)
      if (!s || !t) return ''
      const geo =
        edgeRouting === 'orthogonal'
          ? computeOrthogonalBetweenNodes(s, t)
          : computeBezierBetweenNodes(s, t)
      const dashed = edge.style === 'dashed' || edgeRouting === 'dashed'
      const dashAttr = dashed ? ' stroke-dasharray="6 4"' : ''
      const stroke = edge.color || line
      const label = edge.label
        ? `<text x="${geo.midX}" y="${geo.midY - 6}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11" fill="${escapeXml(ink2)}">${escapeXml(edge.label)}</text>`
        : ''
      return `<path d="${escapeXml(geo.path)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1.75"${dashAttr} />${label}`
    })
    .filter(Boolean)
    .join('\n  ')

  const sortedNodes = [...nodes].sort((a, b) => {
    if (a.kind === 'frame' && b.kind !== 'frame') return -1
    if (a.kind !== 'frame' && b.kind === 'frame') return 1
    return a.z_index - b.z_index
  })

  const nodeSvg = sortedNodes
    .map((n) => {
      const w = n.w || 260
      const h = effectiveNodeHeight(n)
      const isFrame = n.kind === 'frame'
      const fill = isFrame
        ? bgSurface
        : (n.color && NOTE_FILL_FALLBACK[n.color]) || bgSurface
      const opacityAttr = isFrame ? ' fill-opacity="0.55"' : ''
      const title = escapeXml((n.title || n.kind).slice(0, 46))
      const body = escapeXml((n.body_md || '').replace(/\s+/g, ' ').slice(0, 64))
      return `<g transform="translate(${n.x}, ${n.y})">
    <rect width="${w}" height="${h}" rx="14" fill="${escapeXml(fill)}"${opacityAttr} stroke="${escapeXml(line)}" stroke-width="1.25" />
    <text x="14" y="24" font-family="system-ui, sans-serif" font-size="13" font-weight="600" fill="${escapeXml(ink)}">${title}</text>
    ${body ? `<text x="14" y="46" font-family="system-ui, sans-serif" font-size="11" fill="${escapeXml(ink2)}">${body}</text>` : ''}
  </g>`
    })
    .join('\n  ')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${vbW}" height="${vbH}" viewBox="${vbX} ${vbY} ${vbW} ${vbH}">
  <title>${escapeXml(boardTitle)}</title>
  <rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="${escapeXml(bgCanvas)}" />
  <text x="${vbX + 20}" y="${vbY + 26}" font-family="system-ui, sans-serif" font-size="13" font-weight="600" fill="${escapeXml(ink2)}">${escapeXml(boardTitle)}</text>
  ${edgeSvg}
  ${nodeSvg}
</svg>`
}
