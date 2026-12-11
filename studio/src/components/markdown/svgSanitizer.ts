import DOMPurify from 'dompurify'

// Strict allowlist sanitizer for SVG written by an agent (§4.2).
//
// The result is rebuilt from scratch rather than "cleaned in place": the XML is parsed with
// `DOMParser('image/svg+xml')`, walked, and re-serialised by this file. Element and attribute NAMES
// can only come from the allowlists below, and every value is escaped, so no input can smuggle
// markup out through a name or a quote. What is left to police are the values that can carry a
// reference: `href`, `style`, and `url(…)`. Those are restricted to same-document fragments.
//
// Dropped on purpose: <script>, <foreignObject>, <iframe>/<object>/<embed>, <image>/<feImage>
// (external loads), <a> (navigation), <style> (CSS in an inline SVG is document-global and could
// restyle the whole app), SMIL animation (<animate*>, <set>), `on*` handlers, `class` (would match
// the app's own utility classes), and any `javascript:` / `vbscript:` / `data:` value.

const SVG_NS = 'http://www.w3.org/2000/svg'

export type SvgRejectReason = 'empty' | 'too-large' | 'doctype' | 'parse' | 'not-svg' | 'too-complex'

export type SvgSanitizeResult =
  | {
      ok: true
      /** Self-contained `<svg xmlns=…>` markup, safe to inject with `innerHTML`. */
      svg: string
      /** Unsafe elements / attributes / declarations that were stripped. */
      removed: number
    }
  | { ok: false; reason: SvgRejectReason }

export interface SvgSanitizeOptions {
  /**
   * Prefix for every `id` and every reference to one. Two diagrams in one page would otherwise
   * share `#grad` and the second would silently paint with the first one's gradient.
   */
  idPrefix?: string
}

const MAX_SOURCE_CHARS = 300_000
const MAX_ELEMENTS = 3_000
const MAX_USE = 48
const MAX_DEPTH = 48
const MAX_ATTR_CHARS = 120_000

const ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc',
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan',
  'linearGradient', 'radialGradient', 'stop', 'pattern', 'clipPath', 'mask', 'marker',
  'filter', 'feBlend', 'feColorMatrix', 'feComposite', 'feDropShadow', 'feFlood', 'feGaussianBlur', 'feMerge', 'feMergeNode', 'feOffset',
])

/** Elements whose character data is part of the picture (labels, accessible name). */
const TEXT_ELEMENTS = new Set(['text', 'tspan', 'title', 'desc'])

const ATTRIBUTES = new Set([
  // geometry
  'viewBox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'fr',
  'd', 'points', 'transform', 'preserveAspectRatio', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust',
  // paint
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-miterlimit', 'stroke-opacity', 'fill-opacity', 'fill-rule', 'clip-rule', 'opacity', 'color', 'stop-color',
  'stop-opacity', 'flood-color', 'flood-opacity', 'paint-order', 'vector-effect', 'shape-rendering', 'text-rendering',
  // text
  'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'text-decoration', 'dominant-baseline',
  'alignment-baseline', 'baseline-shift', 'letter-spacing', 'word-spacing', 'writing-mode',
  // visibility + references (references are validated below)
  'display', 'visibility', 'clip-path', 'mask', 'filter', 'marker-start', 'marker-mid', 'marker-end',
  // gradients, patterns, clips, masks, markers
  'gradientUnits', 'gradientTransform', 'spreadMethod', 'offset', 'patternUnits', 'patternContentUnits',
  'patternTransform', 'clipPathUnits', 'maskUnits', 'maskContentUnits', 'markerWidth', 'markerHeight', 'markerUnits',
  'refX', 'refY', 'orient',
  // filter primitives
  'filterUnits', 'primitiveUnits', 'in', 'in2', 'result', 'stdDeviation', 'mode', 'type', 'values', 'operator',
  'k1', 'k2', 'k3', 'k4',
  // identity / a11y / inline style
  'id', 'style', 'aria-label', 'aria-hidden',
])

/** Properties an inline `style=""` may set. Layout (`position`, `z-index`, `width`…) is deliberately absent. */
const STYLE_PROPERTIES = new Set([
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit', 'stroke-opacity', 'opacity', 'color', 'stop-color',
  'stop-opacity', 'flood-color', 'flood-opacity', 'paint-order', 'vector-effect', 'shape-rendering',
  'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'text-decoration', 'dominant-baseline',
  'letter-spacing', 'word-spacing', 'display', 'visibility', 'clip-path', 'mask', 'filter',
  'marker-start', 'marker-mid', 'marker-end', 'transform', 'transform-origin',
])

const ID_RE = /^[A-Za-z_][\w:.-]*$/
/**
 * Drops every character a URL parser ignores or a human cannot see (C0/C1 controls, spaces, soft
 * hyphen, zero-width and line-separator marks, BOM), so `jav\tascript:` cannot hide from the checks.
 */
function stripInvisible(value: string): string {
  let out = ''
  for (const ch of value) {
    const c = ch.codePointAt(0) ?? 0
    const invisible =
      c <= 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0xad || (c >= 0x200b && c <= 0x200f) || c === 0x2028 || c === 0x2029 || c === 0xfeff
    if (!invisible) out += ch
  }
  return out
}
const DANGEROUS_RE = /javascript:|vbscript:|data:|expression\(|@import|-moz-binding|behavior:/i
const LOCAL_URL_RE = /url\(\s*(['"]?)\s*#([A-Za-z_][\w:.-]*)\s*\1\s*\)/gi

const isDangerous = (value: string): boolean => DANGEROUS_RE.test(stripInvisible(value))

/**
 * `url(#a) url(#b)` → prefixed copies. Any `url(` that is not a plain same-document reference
 * (`http:`, `data:`, relative files, escapes) makes the whole value unusable (`null`).
 */
function rewriteReferences(value: string, prefix: string): string | null {
  if (/url\s*\(/i.test(value.replace(LOCAL_URL_RE, ''))) return null
  return value.replace(LOCAL_URL_RE, (_m, _q, id: string) => `url(#${prefix}${id})`)
}

interface WalkState {
  prefix: string
  removed: number
  elements: number
  uses: number
  complex: boolean
}

function cleanStyle(value: string, st: WalkState): string {
  const kept: string[] = []
  for (const declaration of value.split(';')) {
    if (!declaration.trim()) continue
    const colon = declaration.indexOf(':')
    const property = colon > 0 ? declaration.slice(0, colon).trim().toLowerCase() : ''
    const raw = colon > 0 ? declaration.slice(colon + 1).trim() : ''
    const rewritten =
      property && STYLE_PROPERTIES.has(property) && raw && !/[\\<>{}]|\/\*/.test(raw) && !isDangerous(raw)
        ? rewriteReferences(raw, st.prefix)
        : null
    if (rewritten === null) st.removed += 1
    else kept.push(`${property}:${rewritten}`)
  }
  return kept.join(';')
}

function cleanAttribute(attr: Attr, st: WalkState): [name: string, value: string] | null {
  const name = attr.name
  const lower = name.toLowerCase()
  if (lower.startsWith('xmlns')) return null // namespace plumbing is re-emitted on the root
  if (lower.startsWith('on')) {
    st.removed += 1
    return null
  }
  const value = attr.value
  if (value.length > MAX_ATTR_CHARS) {
    st.removed += 1
    return null
  }
  if (lower === 'href' || lower === 'xlink:href') {
    const target = value.trim()
    if (!target.startsWith('#') || !ID_RE.test(target.slice(1))) {
      st.removed += 1
      return null
    }
    return ['href', `#${st.prefix}${target.slice(1)}`]
  }
  if (!ATTRIBUTES.has(name)) {
    if (isDangerous(value)) st.removed += 1
    return null
  }
  if (isDangerous(value)) {
    st.removed += 1
    return null
  }
  if (name === 'id') return ID_RE.test(value) ? ['id', st.prefix + value] : null
  if (name === 'style') {
    const css = cleanStyle(value, st)
    return css ? ['style', css] : null
  }
  if (/url\s*\(/i.test(value)) {
    const rewritten = rewriteReferences(value, st.prefix)
    if (rewritten === null) {
      st.removed += 1
      return null
    }
    return [name, rewritten]
  }
  return [name, value]
}

const escapeAttr = (v: string): string => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeText = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const NUMBER_RE = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/

function serialize(el: Element, st: WalkState, depth: number): string {
  const name = el.localName
  const foreign = Boolean(el.namespaceURI) && el.namespaceURI !== SVG_NS
  if (foreign || !ELEMENTS.has(name) || depth > MAX_DEPTH) {
    st.removed += 1
    return ''
  }
  st.elements += 1
  if (st.elements > MAX_ELEMENTS) st.complex = true
  if (st.complex) return ''

  // The root leads with its namespace so a standalone copy reads like any hand-written SVG.
  const attrs = new Map<string, string>(depth === 0 ? [['xmlns', SVG_NS]] : [])
  for (const attr of Array.from(el.attributes)) {
    const cleaned = cleanAttribute(attr, st)
    if (cleaned) attrs.set(cleaned[0], cleaned[1])
  }

  if (name === 'use') {
    st.uses += 1
    // A <use> without a same-document target, or past the cap (exponential <use> chains), is dropped.
    // A rejected `href` was already counted when its attribute was stripped, so it is not counted twice.
    if (!attrs.has('href') || st.uses > MAX_USE) {
      if (st.uses > MAX_USE || !(el.hasAttribute('href') || el.hasAttribute('xlink:href'))) st.removed += 1
      return ''
    }
  }

  if (depth === 0) {
    attrs.set('role', 'img')
    attrs.set('focusable', 'false')
    const w = NUMBER_RE.exec(attrs.get('width') ?? '')
    const h = NUMBER_RE.exec(attrs.get('height') ?? '')
    // Fixed width/height without a viewBox cannot scale to its container: derive one.
    if (!attrs.has('viewBox') && w && h) attrs.set('viewBox', `0 0 ${w[1]} ${h[1]}`)
  }

  let inner = ''
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 1) inner += serialize(node as Element, st, depth + 1)
    else if ((node.nodeType === 3 || node.nodeType === 4) && TEXT_ELEMENTS.has(name)) inner += escapeText(node.nodeValue ?? '')
  }
  const attrText = Array.from(attrs, ([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('')
  return `<${name}${attrText}>${inner}</${name}>`
}

function parseXml(text: string): Document | null {
  if (typeof DOMParser === 'undefined') return null
  try {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    return doc.getElementsByTagName('parsererror').length > 0 ? null : doc
  } catch {
    return null
  }
}

/** Fixes the two XML slips models make most (bare `&`, an undeclared `xlink:` prefix) for one retry. */
function repairXml(text: string): string {
  let out = text.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;')
  if (/\bxlink:/.test(out) && !/xmlns:xlink\s*=/.test(out)) out = out.replace(/<svg\b/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"')
  return out
}

export function sanitizeSvg(source: string, options: SvgSanitizeOptions = {}): SvgSanitizeResult {
  const text = source.trim()
  if (!text) return { ok: false, reason: 'empty' }
  if (text.length > MAX_SOURCE_CHARS) return { ok: false, reason: 'too-large' }
  // Entities / DTDs are never needed for a picture and are a classic XML amplification vector.
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) return { ok: false, reason: 'doctype' }

  const doc = parseXml(text) ?? parseXml(repairXml(text))
  if (!doc) return { ok: false, reason: 'parse' }
  const root = doc.documentElement
  if (!root || root.localName !== 'svg' || (root.namespaceURI && root.namespaceURI !== SVG_NS)) {
    return { ok: false, reason: 'not-svg' }
  }

  const st: WalkState = { prefix: options.idPrefix ?? '', removed: 0, elements: 0, uses: 0, complex: false }
  const rawSvg = serialize(root, st, 0)
  if (st.complex) return { ok: false, reason: 'too-complex' }
  if (!rawSvg) return { ok: false, reason: 'not-svg' }
  // Defense-in-depth: layer DOMPurify SVG profile on top of our strict custom allowlist serializer.
  const svg =
    typeof window !== 'undefined'
      ? DOMPurify.sanitize(rawSvg, {
          USE_PROFILES: { svg: true, svgFilters: true },
          ADD_TAGS: ['use'],
          ADD_ATTR: ['role', 'focusable', 'aria-label', 'aria-hidden'],
          KEEP_CONTENT: true,
        })
      : rawSvg
  return svg ? { ok: true, svg, removed: st.removed } : { ok: false, reason: 'not-svg' }
}

/**
 * Defense-in-depth HTML markup sanitizer via DOMPurify for exported/previewed HTML fragments.
 * Strips scripts, event handlers, forms, and unsafe embeds while preserving semantic formatting.
 */
export function sanitizeHtmlMarkup(html: string): string {
  if (typeof window === 'undefined') return html
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'select'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
  })
}
