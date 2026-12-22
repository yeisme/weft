// DOM side of the Live rich block editor. The editing surface is real, CSS-styled DOM
// (`<strong>`, `<a>`, atoms …); this module turns it back into canonical Markdown and maps caret
// positions between DOM points and offsets into that Markdown, so the `/` and `@` overlays — which
// speak "string + offset" — work on it unchanged.
//
// Contract (unit-tested): text nodes serialise verbatim (NBSP → space), formatting elements add
// their delimiters, whitespace hugging a delimiter is moved outside it, empty / space-only
// formatting vanishes, atoms emit their stored source, a trailing `<br>` is only a caret
// placeholder. Anything unknown serialises as its children — never as data loss.

export interface DomPoint {
  node: Node
  offset: number
}

type Hit = [index: number, offset: number]
interface Piece {
  s: string
  hits: Hit[]
}
type PointIndex = Map<Node, Hit[]>

const ELEMENT_NODE = 1
const TEXT_NODE = 3
const MARKS: Record<string, string> = { strong: '**', b: '**', em: '*', i: '*', del: '~~', s: '~~', strike: '~~', mark: '==' }

export const isAtom = (el: Element): boolean => el.hasAttribute('data-md-atom')

function indexPoints(points: readonly DomPoint[]): PointIndex {
  const index: PointIndex = new Map()
  points.forEach((p, i) => {
    const hits = index.get(p.node)
    if (hits) hits.push([i, p.offset])
    else index.set(p.node, [[i, p.offset]])
  })
  return index
}

function shift(piece: Piece, by: number): Hit[] {
  return piece.hits.map(([i, o]) => [i, o + by])
}

/** Wraps `inner` in `open`/`close`, moving edge whitespace outside and dropping empty formatting. */
function wrap(inner: Piece, open: string, close = open): Piece {
  const core = inner.s
  if (core.trim() === '') return inner
  const lead = core.length - core.trimStart().length
  const trail = core.length - core.trimEnd().length
  const s = core.slice(0, lead) + open + core.slice(lead, core.length - trail) + close + core.slice(core.length - trail)
  // Positions INSIDE the element map inside the delimiters — even at its very edges — while the whitespace
  // that was moved out maps outside them: `<strong>|bold</strong>` is `**|bold**`, never `|**bold**`.
  const bodyEnd = core.length - trail
  const map = (o: number) => (o < lead ? o : o <= bodyEnd ? o + open.length : o + open.length + close.length)
  return { s, hits: inner.hits.map(([i, o]) => [i, map(o)]) }
}

function seriChildren(el: Node, index: PointIndex): Piece {
  const here = index.get(el)
  const nodes = Array.from(el.childNodes)
  let s = ''
  const hits: Hit[] = []
  const resolve = (k: number) => {
    if (here) for (const [i, o] of here) if (o === k) hits.push([i, s.length])
  }
  nodes.forEach((child, k) => {
    resolve(k)
    const piece = seri(child, index, k === nodes.length - 1)
    hits.push(...shift(piece, s.length))
    s += piece.s
  })
  resolve(nodes.length)
  return { s, hits }
}

function seri(node: Node, index: PointIndex, isLast: boolean): Piece {
  if (node.nodeType === TEXT_NODE) {
    const s = (node.nodeValue ?? '').replace(/\u00a0/g, ' ')
    return { s, hits: (index.get(node) ?? []).map(([i, o]) => [i, Math.min(o, s.length)] as Hit) }
  }
  if (node.nodeType !== ELEMENT_NODE) return { s: '', hits: [] }
  const el = node as Element
  const tag = el.tagName.toLowerCase()

  if (isAtom(el)) {
    const hits = (index.get(el) ?? []).map(([i]) => [i, 0] as Hit)
    return { s: el.getAttribute('data-md-src') ?? '', hits }
  }
  if (tag === 'br') return { s: isLast ? '' : '\n', hits: [] }
  if (tag === 'input' || tag === 'script' || tag === 'style' || tag === 'img') return { s: '', hits: [] }

  const inner = seriChildren(el, index)
  if (MARKS[tag]) return wrap(inner, MARKS[tag])
  if (tag === 'code') {
    return wrap({ s: inner.s.replace(/`/g, "'"), hits: inner.hits }, '`')
  }
  if (tag === 'a') {
    const href = (el.getAttribute('href') ?? '').trim().replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')
    const label = inner.s.replace(/\n/g, ' ').replace(/\]/g, ')')
    if (!href || label.trim() === '') return inner
    return { s: `[${label}](${href})`, hits: inner.hits.map(([i, o]) => [i, o + 1] as Hit) }
  }
  if ((tag === 'div' || tag === 'p') && el.previousSibling) {
    return { s: `\n${inner.s}`, hits: shift(inner, 1) }
  }
  return inner
}

/** The single structural element (`<h2>`, `<p>`, `<ul>` …) the host wraps, or null when it was edited away. */
export function findBlockElement(host: HTMLElement): HTMLElement | null {
  const kids = Array.from(host.childNodes).filter(
    (n) => !(n.nodeType === TEXT_NODE && !(n.nodeValue ?? '').trim()) && !(n.nodeType === ELEMENT_NODE && (n as Element).tagName === 'BR'),
  )
  const only = kids.length === 1 ? kids[0] : null
  return only && only.nodeType === ELEMENT_NODE && (only as HTMLElement).dataset.mdKind ? (only as HTMLElement) : null
}

export interface RichSerialization {
  md: string
  /** One Markdown offset per requested point (`-1` when the point lies outside the surface). */
  offsets: number[]
}

/** Serialises the surface to Markdown, resolving each of `points` to its offset in that Markdown. */
export function serializeRich(host: HTMLElement, points: readonly DomPoint[] = []): RichSerialization {
  const index = indexPoints(points)
  const offsets = points.map(() => -1)
  const apply = (hits: Hit[], base: (o: number) => number) => {
    for (const [i, o] of hits) offsets[i] = base(o)
  }
  const block = findBlockElement(host)

  if (!block) {
    const piece = seriChildren(host, index)
    apply(piece.hits, (o) => o)
    return { md: piece.s, offsets }
  }

  const kind = block.dataset.mdKind
  const blockHits = index.get(block)
  let md = ''
  if (kind === 'ul' || kind === 'ol') {
    const items = Array.from(block.children).filter((c) => c.tagName === 'LI') as HTMLElement[]
    let prefix = kind === 'ol' ? '1. ' : '- '
    items.forEach((li, k) => {
      prefix = li.dataset.mdPrefix ?? prefix
      if (k > 0) md += '\n'
      const base = md.length + prefix.length
      for (const [i, o] of blockHits ?? []) if (o === k) offsets[i] = base
      const piece = seriChildren(li, index)
      apply(piece.hits, (o) => base + o)
      md += prefix + piece.s
    })
    for (const [i, o] of blockHits ?? []) if (o >= items.length) offsets[i] = md.length
  } else {
    const prefix = block.dataset.mdPrefix ?? ''
    const piece = seriChildren(block, index)
    if (kind === 'quote') {
      // Every soft line of a quote carries the prefix; offsets skip the prefixes inserted before them.
      md = piece.s.split('\n').map((l) => prefix + l).join('\n')
      apply(piece.hits, (o) => prefix.length + o + prefix.length * (piece.s.slice(0, o).split('\n').length - 1))
    } else {
      md = prefix + piece.s
      apply(piece.hits, (o) => prefix.length + o)
    }
  }
  for (const [i, o] of index.get(host) ?? []) offsets[i] = o === 0 ? (block.dataset.mdPrefix ?? '').length : md.length
  return { md, offsets }
}

export const richValue = (host: HTMLElement): string => serializeRich(host).md

/** Every DOM position a caret can occupy (atoms are opaque, `<br>` placeholders are skipped). */
function collectStops(root: Node, out: DomPoint[] = []): DomPoint[] {
  if (root.nodeType === TEXT_NODE) {
    const len = (root.nodeValue ?? '').length
    for (let i = 0; i <= len; i += 1) out.push({ node: root, offset: i })
    return out
  }
  if (root.nodeType !== ELEMENT_NODE) return out
  const el = root as Element
  if (isAtom(el) || el.getAttribute('contenteditable') === 'false' || el.tagName === 'INPUT' || el.tagName === 'BR') return out
  for (let k = 0; k <= el.childNodes.length; k += 1) out.push({ node: el, offset: k })
  el.childNodes.forEach((child) => collectStops(child, out))
  return out
}

/** The DOM position for Markdown offset `target`: the first caret spot at or after it, text nodes preferred. */
export function domPointAtOffset(host: HTMLElement, target: number): DomPoint {
  const stops = collectStops(host)
  const { offsets } = serializeRich(host, stops)
  let best = -1
  for (let i = 0; i < stops.length; i += 1) {
    const o = offsets[i]
    if (o < 0 || o < target) continue
    const isText = stops[i].node.nodeType === TEXT_NODE
    if (best === -1 || o < offsets[best] || (o === offsets[best] && isText && stops[best].node.nodeType !== TEXT_NODE)) best = i
  }
  if (best === -1) {
    for (let i = 0; i < stops.length; i += 1) if (offsets[i] >= 0 && (best === -1 || offsets[i] >= offsets[best])) best = i
  }
  return best === -1 ? { node: host, offset: 0 } : stops[best]
}

export interface RichSelection {
  md: string
  start: number
  end: number
}

/** The live selection as Markdown offsets, or null when it is not inside `host`. */
export function readRichSelection(host: HTMLElement): RichSelection | null {
  const sel = host.ownerDocument.getSelection?.()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!host.contains(range.startContainer) || !host.contains(range.endContainer)) return null
  const { md, offsets } = serializeRich(host, [
    { node: range.startContainer, offset: range.startOffset },
    { node: range.endContainer, offset: range.endOffset },
  ])
  const fix = (o: number) => (o < 0 ? md.length : o)
  return { md, start: fix(offsets[0]), end: fix(offsets[1]) }
}

export function writeRichSelection(host: HTMLElement, start: number, end: number = start): void {
  const doc = host.ownerDocument
  const sel = doc.getSelection?.()
  if (!sel) return
  const a = domPointAtOffset(host, start)
  const b = end === start ? a : domPointAtOffset(host, end)
  const range = doc.createRange()
  range.setStart(a.node, a.offset)
  range.setEnd(b.node, b.offset)
  sel.removeAllRanges()
  sel.addRange(range)
}

/** Deletes whatever is selected inside `host` (execCommand keeps native undo; Range is the jsdom fallback). */
export function deleteRichSelection(host: HTMLElement): void {
  const doc = host.ownerDocument
  const sel = doc.getSelection?.()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return
  if (typeof doc.execCommand === 'function' && doc.execCommand('delete')) return
  const range = sel.getRangeAt(0)
  range.deleteContents()
  range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
}

/** Inserts plain text at the caret (replacing the selection). Returns true when the DOM was changed directly. */
export function insertRichText(host: HTMLElement, text: string): boolean {
  const doc = host.ownerDocument
  if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) return false
  const sel = doc.getSelection?.()
  if (!sel || sel.rangeCount === 0 || !host.contains(sel.anchorNode)) return false
  const range = sel.getRangeAt(0)
  range.deleteContents()
  const node = doc.createTextNode(text)
  range.insertNode(node)
  range.setStartAfter(node)
  range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
  return true
}
