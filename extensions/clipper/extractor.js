// Pure, DOM-independent helper module for Weft Clipper 2.0.
// Safe to import in MV3 service workers, popup pages, and Node.js (`node --test`).

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  middot: '·',
  bull: '•',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
}

const GENERIC_FONT_FAMILIES = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'arial',
  'helvetica',
  'helvetica neue',
  'emoji',
  'math',
  'fangsong',
])

const TRACKING_QUERY_PREFIXES = ['utm_', 'fbclid', 'gclid', 'mc_cid', 'mc_eid']

/**
 * Decodes common HTML entities and numeric character references.
 */
export function decodeHtmlEntities(input) {
  if (!input) return ''
  return String(input).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full
    }
    const mapped = NAMED_ENTITIES[body.toLowerCase()]
    return mapped !== undefined ? mapped : full
  })
}

/**
 * Resolves a possibly relative URL against a base URL, blocking javascript:/vbscript: links.
 */
export function resolveSafeUrl(rawUrl, baseUrl = '') {
  const trimmed = decodeHtmlEntities(String(rawUrl || '')).trim()
  if (!trimmed || trimmed.startsWith('#')) return ''
  const lower = trimmed.toLowerCase()
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text/html')) {
    return ''
  }
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed)
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return ''
    return resolved.toString()
  } catch {
    return ''
  }
}

/**
 * Strips common tracking query params (utm_*, fbclid, gclid) for cleaner display & dedupe.
 */
export function cleanDisplayUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim())
    for (const key of [...u.searchParams.keys()]) {
      const kl = key.toLowerCase()
      if (TRACKING_QUERY_PREFIXES.some((p) => (p.endsWith('_') ? kl.startsWith(p) : kl === p))) {
        u.searchParams.delete(key)
      }
    }
    return u.toString()
  } catch {
    return String(rawUrl || '').trim()
  }
}

function extractAttr(tagAttrs, name) {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`, 'i')
  const match = re.exec(tagAttrs || '')
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : ''
}

function stripTagsToText(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim()
}

function detectCodeLanguage(attrs) {
  const cls = extractAttr(attrs, 'class')
  const match = /(?:language|lang)-([a-zA-Z0-9+#._-]{1,20})/i.exec(cls)
  return match ? match[1].toLowerCase() : ''
}

function extractPreferredContentRegion(html) {
  const src = String(html || '')
  const candidates = [
    /<article\b[^>]*>([\s\S]*?)<\/article>/gi,
    /<main\b[^>]*>([\s\S]*?)<\/main>/gi,
  ]
  for (const re of candidates) {
    let best = ''
    let bestLen = 0
    for (const m of src.matchAll(re)) {
      const inner = m[1] || ''
      const plainLen = stripTagsToText(inner).length
      if (plainLen > bestLen) {
        best = inner
        bestLen = plainLen
      }
    }
    if (bestLen >= 100) return best
  }
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(src)
  return bodyMatch ? bodyMatch[1] : src
}

function convertInlineHtmlToMarkdown(fragment, baseUrl) {
  let out = String(fragment || '')

  // Protect inline <code> spans first so inner chars aren't mangled.
  const codeSlots = []
  out = out.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => {
    const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
    if (!text) return ''
    const fence = text.includes('`') ? '``' : '`'
    const token = `\uE000CODE${codeSlots.length}\uE001`
    codeSlots.push(`${fence}${text}${fence}`)
    return token
  })

  // Images
  out = out.replace(/<img\b([^>]*)>/gi, (_, attrs) => {
    const src = resolveSafeUrl(extractAttr(attrs, 'src') || extractAttr(attrs, 'data-src'), baseUrl)
    if (!src) return ''
    const w = Number.parseInt(extractAttr(attrs, 'width'), 10)
    const h = Number.parseInt(extractAttr(attrs, 'height'), 10)
    if ((Number.isFinite(w) && w > 0 && w <= 2) || (Number.isFinite(h) && h > 0 && h <= 2)) {
      return ''
    }
    const alt = decodeHtmlEntities(extractAttr(attrs, 'alt')).replace(/[\r\n]+/g, ' ').trim()
    return `![${alt || 'image'}](${src})`
  })

  // Links
  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs, inner) => {
    const href = resolveSafeUrl(extractAttr(attrs, 'href'), baseUrl)
    const label = convertInlineHtmlToMarkdown(inner, baseUrl).replace(/\s+/g, ' ').trim()
    if (!label) return ''
    if (!href) return label
    if (label === href) return `<${href}>`
    return `[${label}](${href})`
  })

  // Bold & emphasis
  out = out.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
    const text = convertInlineHtmlToMarkdown(inner, baseUrl).trim()
    return text ? `**${text}**` : ''
  })
  out = out.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
    const text = convertInlineHtmlToMarkdown(inner, baseUrl).trim()
    return text ? `*${text}*` : ''
  })
  out = out.replace(/<(del|s)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
    const text = convertInlineHtmlToMarkdown(inner, baseUrl).trim()
    return text ? `~~${text}~~` : ''
  })

  // Line breaks
  out = out.replace(/<br\s*\/?>/gi, '\n')
  // Strip remaining inline tags
  out = out.replace(/<[^>]+>/g, '')
  out = decodeHtmlEntities(out)
  out = out.replace(/\u00A0/g, ' ')
  out = out.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n')
  out = out.replace(/[ \t]{2,}/g, ' ')

  // Restore inline code slots
  out = out.replace(/\uE000CODE(\d+)\uE001/g, (_, idx) => codeSlots[Number(idx)] ?? '')
  return out
}

/**
 * Converts raw or main-content HTML into clean, readable Markdown.
 * Strips boilerplate (<script>, <style>, <nav>, <footer>, <aside>, <form>, <svg>),
 * preserves headings, lists, blockquotes, fenced code blocks, links, and images.
 */
export function htmlToCleanMarkdown(rawHtml, options = {}) {
  const {
    baseUrl = '',
    title = '',
    note = '',
    includeHeader = false,
    maxLength = 60000,
  } = options

  let working = extractPreferredContentRegion(rawHtml)

  // Remove HTML comments, void form inputs, & non-content chrome blocks
  working = working.replace(/<!--[\s\S]*?-->/g, '')
  working = working.replace(/<(?:input|meta|link)\b[^>]*>/gi, '')
  working = working.replace(
    /<(script|style|noscript|template|svg|iframe|nav|footer|aside|form|button|dialog)\b[^>]*>[\s\S]*?<\/\1>/gi,
    '\n',
  )
  working = working.replace(
    /<(div|span|section|p|ul|ol|li|header)\b[^>]*(?:aria-hidden\s*=\s*["']true["']|\shidden(?:\s*=\s*["'][^"']*["']|(?=[\s/>])))[^>]*>[\s\S]*?<\/\1>/gi,
    '\n',
  )

  // Extract fenced code blocks before block conversion so indentation & newlines stay intact
  const preSlots = []
  working = working.replace(
    /<pre\b([^>]*)>\s*(?:<code\b([^>]*)>)?([\s\S]*?)(?:<\/code>)?\s*<\/pre>/gi,
    (_, preAttrs, codeAttrs, inner) => {
      const lang = detectCodeLanguage(codeAttrs) || detectCodeLanguage(preAttrs)
      const code = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ''))
        .replace(/\r\n/g, '\n')
        .replace(/^\n+|\n+$/g, '')
      if (!code) return '\n'
      const token = `\n\n\uE002PRE${preSlots.length}\uE003\n\n`
      preSlots.push(`\`\`\`${lang}\n${code}\n\`\`\``)
      return token
    },
  )

  // Blockquotes
  working = working.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    const text = convertInlineHtmlToMarkdown(
      inner.replace(/<\/(p|div|li)>/gi, '\n'),
      baseUrl,
    ).trim()
    if (!text) return '\n'
    const quoted = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `> ${line}`)
      .join('\n')
    return `\n\n${quoted}\n\n`
  })

  // Ordered lists
  working = working.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_, inner) => {
    let idx = 0
    const items = []
    for (const m of inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
      const text = convertInlineHtmlToMarkdown(m[1], baseUrl).replace(/\n+/g, ' ').trim()
      if (text) {
        idx += 1
        items.push(`${idx}. ${text}`)
      }
    }
    return items.length ? `\n\n${items.join('\n')}\n\n` : '\n'
  })

  // Unordered lists
  working = working.replace(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi, (_, inner) => {
    const items = []
    for (const m of inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
      const text = convertInlineHtmlToMarkdown(m[1], baseUrl).replace(/\n+/g, ' ').trim()
      if (text) items.push(`- ${text}`)
    }
    return items.length ? `\n\n${items.join('\n')}\n\n` : '\n'
  })

  // Headings h1..h6
  const normalizedTitle = String(title || '').trim().toLowerCase()
  let skippedFirstH1 = false
  working = working.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, levelStr, inner) => {
    const level = Number(levelStr)
    const text = convertInlineHtmlToMarkdown(inner, baseUrl).replace(/\n+/g, ' ').trim()
    if (!text) return '\n'
    if (includeHeader && level === 1 && !skippedFirstH1 && normalizedTitle && text.toLowerCase() === normalizedTitle) {
      skippedFirstH1 = true
      return '\n'
    }
    return `\n\n${'#'.repeat(level)} ${text}\n\n`
  })

  // Horizontal rules
  working = working.replace(/<hr\s*\/?>/gi, '\n\n---\n\n')

  // Paragraphs & generic block containers
  working = working.replace(/<(p|figcaption|dt|dd|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
    const text = convertInlineHtmlToMarkdown(inner, baseUrl).trim()
    return text ? `\n\n${text}\n\n` : '\n'
  })

  // Separate remaining divs/sections cleanly
  working = working.replace(/<\/(div|section|header|article|main|table|figure)>/gi, '\n\n')
  working = working.replace(/<(div|section|header|article|main|table|figure|tbody|thead|td|th)\b[^>]*>/gi, '\n')

  // Convert remaining inline markup
  let body = convertInlineHtmlToMarkdown(working, baseUrl)

  // Restore fenced code blocks
  body = body.replace(/\uE002PRE(\d+)\uE003/g, (_, idx) => preSlots[Number(idx)] ?? '')

  // Normalize line spacing without breaking code blocks
  const parts = body.split(/(```[\s\S]*?```)/g)
  body = parts
    .map((part) => {
      if (part.startsWith('```')) return part
      return part
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    })
    .filter(Boolean)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  const sections = []
  if (includeHeader) {
    const safeTitle = String(title || '').trim() || 'Web Clip'
    sections.push(`# ${safeTitle}`)
    const cleanUrl = cleanDisplayUrl(baseUrl)
    if (cleanUrl) sections.push(`Source: ${cleanUrl}`)
    const cleanNote = String(note || '').trim()
    if (cleanNote) {
      sections.push(
        cleanNote
          .split(/\r?\n/)
          .map((l) => `> ${l.trim()}`)
          .join('\n'),
      )
    }
  }
  if (body) sections.push(body)

  let result = sections.join('\n\n').trim()
  if (result.length > maxLength) {
    result = `${result.slice(0, maxLength - 1).trimEnd()}…`
  }
  return result
}

/**
 * Counts headings & approximate words/characters for popup preview metadata.
 */
export function summarizeMarkdownStats(markdown) {
  const text = String(markdown || '').trim()
  if (!text) return { chars: 0, headings: 0, lines: 0, excerpt: '' }
  const lines = text.split('\n')
  const headings = lines.filter((l) => /^#{1,6}\s+\S/.test(l)).length
  const plainLines = lines
    .map((l) => l.replace(/^#+\s+/, '').replace(/^>\s+/, '').trim())
    .filter((l) => l && !l.startsWith('Source:') && !l.startsWith('```'))
  const excerpt = plainLines.slice(0, 3).join(' ').slice(0, 220)
  return { chars: text.length, headings, lines: lines.length, excerpt }
}

/**
 * Parses comma / Chinese-comma / newline-separated tags into normalized, deduplicated keys.
 */
export function parseTagInput(raw) {
  if (Array.isArray(raw)) return normalizeTags(raw)
  return normalizeTags(String(raw || '').split(/[,，\n]+/))
}

export function normalizeTags(list) {
  const seen = new Set()
  const out = []
  for (const item of list || []) {
    const cleaned = String(item || '')
      .trim()
      .replace(/^#+/, '')
      .trim()
      .toLowerCase()
    if (!cleaned || seen.has(cleaned)) continue
    seen.add(cleaned)
    out.push(cleaned)
  }
  return out
}

export function toggleTagInInput(raw, tag) {
  const target = normalizeTags([tag])[0]
  if (!target) return String(raw || '')
  const current = parseTagInput(raw)
  const exists = current.includes(target)
  const next = exists ? current.filter((t) => t !== target) : [...current, target]
  return next.join(', ')
}

/**
 * Builds a cycle-safe flat list of manual folders ordered as an indented hierarchy
 * using `parent_id`, matching Weft's `folderTree.ts` semantics.
 */
export function buildFolderHierarchy(collections) {
  const manual = (collections || []).filter((c) => c && c.id && c.kind !== 'smart')
  const byId = new Map()
  for (const col of manual) byId.set(col.id, col)

  const childrenMap = new Map()
  const roots = []

  for (const col of manual) {
    const pid = String(col.parent_id || '').trim()
    if (pid && pid !== col.id && byId.has(pid)) {
      const list = childrenMap.get(pid) || []
      list.push(col)
      childrenMap.set(pid, list)
    } else {
      roots.push(col)
    }
  }

  const placed = new Set()
  const out = []

  const visit = (folder, depth, prefix, stack) => {
    placed.add(folder.id)
    const nextStack = new Set(stack)
    nextStack.add(folder.id)
    const name = String(folder.name || 'Untitled').trim() || 'Untitled'
    const trail = [...prefix, name]
    const indentPrefix = depth > 0 ? `${'\u00A0\u00A0'.repeat(depth)}↳ ` : ''
    const itemCount = Number.isFinite(folder.item_count)
      ? folder.item_count
      : Array.isArray(folder.items)
        ? folder.items.length
        : 0

    out.push({
      id: folder.id,
      name,
      parentId: String(folder.parent_id || '').trim(),
      depth,
      itemCount,
      color: folder.color || '',
      pathLabel: trail.join(' / '),
      displayLabel: `${indentPrefix}${name}`,
      optionLabel: itemCount > 0 ? `${indentPrefix}${name} (${itemCount})` : `${indentPrefix}${name}`,
    })

    const kids = childrenMap.get(folder.id) || []
    for (const kid of kids) {
      if (nextStack.has(kid.id)) continue
      visit(kid, depth + 1, trail, nextStack)
    }
  }

  for (const root of roots) {
    if (!placed.has(root.id)) visit(root, 0, [], new Set())
  }
  // Rescue disconnected cycles so no folder silently vanishes.
  for (const col of manual) {
    if (!placed.has(col.id)) visit(col, 0, [], new Set())
  }

  return out
}

/**
 * Converts CSS rgb()/rgba()/#rgb/#rrggbb/#rrggbbaa strings to uppercase `#RRGGBB`.
 * Returns null for transparent or unparseable values.
 */
export function rgbToHex(rawColor) {
  const s = String(rawColor || '').trim().toLowerCase()
  if (!s || s === 'transparent' || s === 'none' || s === 'inherit' || s === 'initial') return null

  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s)
  if (hexMatch) {
    const h = hexMatch[1]
    if (h.length === 3 || h.length === 4) {
      if (h.length === 4 && Number.parseInt(h[3] + h[3], 16) < 20) return null
      return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toUpperCase()
    }
    if (h.length === 8 && Number.parseInt(h.slice(6, 8), 16) < 20) return null
    return `#${h.slice(0, 6)}`.toUpperCase()
  }

  // Supports both comma-separated `rgba(22, 21, 19, 0.9)` and CSS Color 4 `rgb(22 21 19 / 90%)`.
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s)
  if (!rgbMatch) return null

  const r = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1]))))
  const g = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2]))))
  const b = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3]))))

  if (rgbMatch[4] !== undefined) {
    const rawAlpha = rgbMatch[4]
    const alpha = rawAlpha.endsWith('%') ? Number.parseFloat(rawAlpha) / 100 : Number.parseFloat(rawAlpha)
    if (!Number.isFinite(alpha) || alpha < 0.08) return null
  }

  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

export function hexToRgb(hex) {
  const norm = rgbToHex(hex)
  if (!norm) return null
  return {
    r: Number.parseInt(norm.slice(1, 3), 16),
    g: Number.parseInt(norm.slice(3, 5), 16),
    b: Number.parseInt(norm.slice(5, 7), 16),
  }
}

export function colorDistance(hexA, hexB) {
  const a = hexToRgb(hexA)
  const b = hexToRgb(hexB)
  if (!a || !b) return Infinity
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b)
}

/**
 * WCAG 2.1 relative luminance (0..1).
 */
export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex)
  if (!rgb) return 1
  const linear = [rgb.r, rgb.g, rgb.b].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

export function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

export function detectColorMode(bgHex) {
  return relativeLuminance(bgHex || '#FFFFFF') < 0.25 ? 'dark' : 'light'
}

export function pickReadableForeground(bgHex) {
  const lightFg = '#FAF9F6'
  const darkFg = '#161513'
  return contrastRatio(bgHex, lightFg) >= contrastRatio(bgHex, darkFg) ? lightFg : darkFg
}

/**
 * Normalizes and deduplicates sampled colors (strings or `{ value, weight }` entries),
 * clustering near-duplicates within RGB Euclidean distance `threshold`.
 */
export function dedupePaletteColors(rawColors, options = {}) {
  const { threshold = 18, limit = 10 } = options
  const freq = new Map()

  for (const entry of rawColors || []) {
    const raw = typeof entry === 'string' ? entry : entry?.value
    const weight = typeof entry === 'object' && Number.isFinite(entry?.weight) ? entry.weight : 1
    const hex = rgbToHex(raw)
    if (!hex) continue
    freq.set(hex, (freq.get(hex) || 0) + Math.max(1, weight))
  }

  const ranked = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const kept = []

  for (const [hex] of ranked) {
    if (kept.some((existing) => colorDistance(existing, hex) < threshold)) continue
    kept.push(hex)
    if (kept.length >= limit) break
  }

  return kept
}

/**
 * Extracts primary non-generic font display name from a CSS font-family stack.
 */
export function extractPrimaryFontName(fontStack) {
  const parts = String(fontStack || '')
    .split(',')
    .map((p) => p.trim().replace(/^['"]+|['"]+$/g, '').trim())
    .filter(Boolean)
  if (!parts.length) return ''
  const custom = parts.find((p) => !GENERIC_FONT_FAMILIES.has(p.toLowerCase()))
  return custom || parts[0]
}

/**
 * Deduplicates CSS font-family stacks by normalized primary font name (case-insensitive).
 */
export function dedupeFontFamilies(rawFonts, options = {}) {
  const { limit = 6 } = options
  const seen = new Set()
  const out = []

  for (const raw of rawFonts || []) {
    const stack = String(raw || '').trim()
    if (!stack) continue
    const primary = extractPrimaryFontName(stack)
    if (!primary) continue
    const key = primary.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ name: primary, stack })
    if (out.length >= limit) break
  }
  return out
}

/**
 * Normalizes and deduplicates CSS border-radius values into a sorted pixel scale + token map.
 */
export function dedupeRadii(rawRadii) {
  const pxSet = new Set()
  let hasPill = false

  for (const raw of rawRadii || []) {
    const s = String(raw || '').trim().toLowerCase()
    if (!s || s === '0px' || s === '0' || s === 'none') continue
    if (s.includes('999') || s === '50%') {
      hasPill = true
      continue
    }
    // Take first corner radius if shorthand like `8px 8px 0px 0px`
    const firstToken = s.split(/\s+/)[0]
    const pxMatch = /^([\d.]+)px$/.exec(firstToken)
    if (!pxMatch) continue
    const n = Math.round(Number.parseFloat(pxMatch[1]))
    if (!Number.isFinite(n) || n <= 0) continue
    if (n >= 96) {
      hasPill = true
      continue
    }
    pxSet.add(n)
  }

  const values = [...pxSet].sort((a, b) => a - b)
  const sm = values[0] ? `${values[0]}px` : '6px'
  const md = values[Math.min(1, values.length - 1)] ? `${values[Math.min(1, values.length - 1)]}px` : '10px'
  const lg = values[values.length - 1] ? `${values[values.length - 1]}px` : '16px'
  const list = values.map((v) => `${v}px`)
  if (hasPill) list.push('9999px')

  return {
    list: list.slice(0, 6),
    shape: {
      radius_sm: sm,
      radius_md: md,
      radius_lg: lg,
      radius_pill: '9999px',
    },
  }
}

/**
 * Synthesizes a complete Weft `/api/v1/design-systems` payload (`design_md` + structured `tokens`)
 * from a live DOM token sample.
 */
export function buildDesignSystemPayload(sample = {}, options = {}) {
  const title = String(sample.title || 'Web Page').trim() || 'Web Page'
  const url = cleanDisplayUrl(sample.url || '')
  const hostname = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  })()

  const bg = rgbToHex(sample.bg) || '#FAF9F6'
  const colorMode = detectColorMode(bg)
  const fallback =
    colorMode === 'dark'
      ? {
          surface: '#1B1A18',
          surface_alt: '#242320',
          ink: '#EDECE8',
          ink_muted: '#A39F97',
          line: '#32302C',
          primary: '#EDECE8',
          accent: '#E8916C',
          ok: '#4FB396',
          warn: '#DF9F54',
          danger: '#E06C65',
        }
      : {
          surface: '#FFFFFF',
          surface_alt: '#F2EFE9',
          ink: '#161513',
          ink_muted: '#5C5852',
          line: '#E2DDD4',
          primary: '#161513',
          accent: '#A8482A',
          ok: '#1F6F5C',
          warn: '#9A5B25',
          danger: '#B43E2F',
        }

  const surface = rgbToHex(sample.surface) || fallback.surface
  const surfaceAlt = rgbToHex(sample.surfaceAlt) || fallback.surface_alt
  const ink = rgbToHex(sample.ink) || fallback.ink
  const inkMuted = rgbToHex(sample.inkMuted) || fallback.ink_muted
  const line = rgbToHex(sample.line) || fallback.line
  const primary = rgbToHex(sample.primary) || fallback.primary
  const primaryFg = rgbToHex(sample.primaryFg) || pickReadableForeground(primary)
  const accent = rgbToHex(sample.accent) || primary || fallback.accent

  const palette = dedupePaletteColors(
    [
      { value: bg, weight: 8 },
      { value: surface, weight: 6 },
      { value: ink, weight: 7 },
      { value: primary, weight: 6 },
      { value: accent, weight: 5 },
      { value: line, weight: 3 },
      ...(Array.isArray(sample.colors) ? sample.colors : []),
    ],
    { threshold: 16, limit: 10 },
  )

  const headingFonts = dedupeFontFamilies(sample.headingFonts || (sample.headingFont ? [sample.headingFont] : []), { limit: 3 })
  const bodyFonts = dedupeFontFamilies(sample.bodyFonts || (sample.bodyFont ? [sample.bodyFont] : []), { limit: 3 })
  const monoFonts = dedupeFontFamilies(sample.monoFonts || (sample.monoFont ? [sample.monoFont] : []), { limit: 2 })
  const allFonts = dedupeFontFamilies(
    [
      ...headingFonts.map((f) => f.stack),
      ...bodyFonts.map((f) => f.stack),
      ...monoFonts.map((f) => f.stack),
      ...(Array.isArray(sample.fonts) ? sample.fonts : []),
    ],
    { limit: 6 },
  )

  const displayFont = headingFonts[0]?.stack || bodyFonts[0]?.stack || 'Georgia, serif'
  const bodyFont = bodyFonts[0]?.stack || '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  const monoFont = monoFonts[0]?.stack || 'ui-monospace, SFMono-Regular, Menlo, monospace'

  const radiiInfo = dedupeRadii(sample.radii || [])
  const spacingUnit = sample.spacingUnit || '4px'

  const tokens = {
    color_mode: colorMode,
    color_variant: 'tonal_spot',
    colors: {
      bg,
      surface,
      surface_alt: surfaceAlt,
      ink,
      ink_muted: inkMuted,
      line,
      primary,
      primary_fg: primaryFg,
      accent,
      ok: fallback.ok,
      warn: fallback.warn,
      danger: fallback.danger,
    },
    typography: {
      display_font: displayFont,
      body_font: bodyFont,
      mono_font: monoFont,
      scale: 'editorial',
    },
    shape: radiiInfo.shape,
    spacing: {
      unit: spacingUnit,
      density: 'comfortable',
    },
  }

  const name = (options.name || `${title.slice(0, 42)} Tokens`).trim()
  const summary = hostname
    ? `Extracted from live DOM of ${hostname} (${colorMode} mode, ${palette.length} swatches, ${allFonts.length || 1} fonts).`
    : `Extracted from live DOM (${colorMode} mode, ${palette.length} swatches).`

  const fontListMd =
    allFonts.length > 0
      ? allFonts.map((f) => `- ${f.name}: \`${f.stack}\``).join('\n')
      : `- Body: \`${bodyFont}\``

  const designMD = [
    `# ${name}`,
    '',
    `> Category: web-extracted | Mode: ${colorMode} | Source: ${url || title}`,
    '',
    '## 1. Visual Philosophy',
    summary,
    '',
    '## 2. Color Tokens',
    `- Background (\`--ds-bg\`): ${bg}`,
    `- Surface (\`--ds-surface\`): ${surface}`,
    `- Surface Alt (\`--ds-surface-alt\`): ${surfaceAlt}`,
    `- Primary Ink (\`--ds-ink\`): ${ink}`,
    `- Muted Ink (\`--ds-ink-muted\`): ${inkMuted}`,
    `- Hairline Border (\`--ds-line\`): ${line}`,
    `- Primary Action (\`--ds-primary\` / \`--ds-primary-fg\`): ${primary} / ${primaryFg}`,
    `- Accent (\`--ds-accent\`): ${accent}`,
    `- Observed Palette: ${palette.map((c) => `\`${c}\``).join(' · ')}`,
    '',
    '## 3. Typography',
    `- Display: ${displayFont}`,
    `- Body: ${bodyFont}`,
    `- Monospace: ${monoFont}`,
    '',
    '### Detected Font Families',
    fontListMd,
    '',
    '## 4. Shape & Radii',
    `- Radius scale: sm ${radiiInfo.shape.radius_sm} · md ${radiiInfo.shape.radius_md} · lg ${radiiInfo.shape.radius_lg} · pill ${radiiInfo.shape.radius_pill}`,
    radiiInfo.list.length ? `- Observed Radii: ${radiiInfo.list.map((r) => `\`${r}\``).join(', ')}` : '- Observed Radii: default scale',
    '',
    '## 5. Layout & Spacing',
    `- Base unit: ${spacingUnit} · Density: comfortable`,
  ].join('\n')

  return {
    name,
    category: 'web-extracted',
    summary,
    source_kind: 'url',
    design_md: designMD,
    tokens,
    palette,
    fonts: allFonts,
    radii: radiiInfo.list,
  }
}

/**
 * Formats a selected web quote / thought spark as Markdown preserving source URL & title.
 */
export function buildSelectionSparkMarkdown({ selectionText, pageTitle = '', pageUrl = '', note = '' }) {
  const quote = String(selectionText || '').trim()
  const cleanUrl = cleanDisplayUrl(pageUrl)
  const cleanTitle = String(pageTitle || '').trim()
  const parts = []

  if (quote) {
    parts.push(
      quote
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join('\n'),
    )
  }
  const cleanNote = String(note || '').trim()
  if (cleanNote) parts.push(cleanNote)

  if (cleanUrl || cleanTitle) {
    const label = cleanTitle || cleanUrl
    parts.push(cleanUrl ? `Source: [${label}](${cleanUrl})` : `Source: ${label}`)
  }
  return parts.join('\n\n').trim()
}

/**
 * Generates a safe filename with extension for `/api/v1/vault/assets:ingest`.
 */
export function deriveFilename(title, ext = 'md', fallback = 'weft-clip') {
  const safeExt = String(ext || 'md').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'md'
  const slug = String(title || '')
    .trim()
    .replace(/[\\/:*?"<>|#%\r\n\t]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return `${slug || fallback}.${safeExt}`
}

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
}

export function inferImageFilename(srcUrl, mimeType = '', fallbackTitle = 'web-image') {
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase()
  const mimeExt = MIME_TO_EXT[cleanMime] || ''

  try {
    if (srcUrl && !srcUrl.startsWith('data:')) {
      const u = new URL(srcUrl)
      const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '')
      const extMatch = /\.([a-zA-Z0-9]{2,5})$/.exec(seg)
      if (seg && extMatch) {
        const base = seg.slice(0, -extMatch[0].length)
        return deriveFilename(base, mimeExt || extMatch[1], 'web-image')
      }
      if (seg) return deriveFilename(seg, mimeExt || 'png', 'web-image')
    }
  } catch {
    // ignore URL parse error
  }
  return deriveFilename(fallbackTitle, mimeExt || 'png', 'web-image')
}

/**
 * Converts any network, HTTP, Weft API envelope, or Chrome extension error
 * into a human-readable bilingual diagnostic with retry/settings hints.
 */
export function formatClipperError(err, locale = 'zh-CN', context = {}) {
  const isZh = String(locale || '').toLowerCase().startsWith('zh')
  const endpoint = context.endpoint || err?.endpoint || 'http://127.0.0.1:17788'
  const status = Number(err?.status || 0)
  const code = String(err?.code || '').trim()
  const rawMessage = String(err?.message || (typeof err === 'string' ? err : '')).trim()
  const lower = rawMessage.toLowerCase()

  // Browser internal / restricted page errors
  if (
    lower.includes('cannot access a chrome://') ||
    lower.includes('cannot access contents of url') ||
    lower.includes('extensions gallery cannot be scripted') ||
    lower.includes('cannot access a chrome-extension://') ||
    lower.includes('active tab') && lower.includes('permission')
  ) {
    return {
      title: isZh ? '当前浏览器页面不支持采集脚本或截图' : 'This browser page cannot be captured',
      detail: isZh
        ? 'Chrome / Edge / Arc 禁止扩展读取内置页（chrome://、扩展商店或空白页）。请切换到普通网页后重试。'
        : 'Browsers restrict scripting and screenshots on internal pages (chrome://, Web Store, or blank tabs). Switch to a regular webpage and retry.',
      code: 'restricted_page',
      retryable: true,
      openSettings: false,
    }
  }

  // Offline / network failure
  if (
    status === 0 &&
    (lower.includes('failed to fetch') ||
      lower.includes('networkerror') ||
      lower.includes('err_connection_refused') ||
      lower.includes('abort') ||
      lower.includes('timeout') ||
      lower.includes('load failed'))
  ) {
    return {
      title: isZh ? '无法连接本地 Weft 服务' : 'Cannot reach local Weft daemon',
      detail: isZh
        ? `未能连接到 ${endpoint}。请先启动 Weft 桌面端或运行 weft up --addr 127.0.0.1:17788，再点击重试。`
        : `No response from ${endpoint}. Launch Weft Desktop or run "weft up --addr 127.0.0.1:17788", then retry.`,
      code: 'daemon_offline',
      retryable: true,
      openSettings: true,
    }
  }

  // Auth / Origin rejection
  if (status === 401 || status === 403 || code === 'forbidden_origin' || code === 'unauthorized') {
    const isCorsOrigin = lower.includes('cross-origin') || lower.includes('disallowed host')
    return {
      title: isZh ? `请求被本地安全策略拒绝（HTTP ${status || 403}）` : `Access rejected by local daemon (HTTP ${status || 403})`,
      detail: isCorsOrigin
        ? isZh
          ? `服务端返回：${rawMessage}。请检查本地 Weft 地址配置与 X-Weft-Token，或确认扩展来源已获允许。`
          : `Daemon replied: ${rawMessage}. Check your Weft endpoint, X-Weft-Token, and allowed origins.`
        : isZh
          ? '请在「本地服务设置」中填入有效的 X-Weft-Token（来自 --token-out 或 Weft 设置）后重试。'
          : 'Enter a valid X-Weft-Token in Local Daemon Settings (from --token-out or Weft Settings) and retry.',
      code: code || `http_${status || 403}`,
      retryable: true,
      openSettings: true,
    }
  }

  if (status === 400) {
    return {
      title: isZh ? '提交参数未通过校验（HTTP 400）' : 'Validation error (HTTP 400)',
      detail:
        rawMessage ||
        (isZh ? '请检查链接、标题或标签格式（标签不支持特殊符号）后重试。' : 'Check URL, title, or tag syntax and retry.'),
      code: code || 'invalid_argument',
      retryable: true,
      openSettings: false,
    }
  }

  if (status === 404) {
    return {
      title: isZh ? '目标资源或接口不存在（HTTP 404）' : 'Target resource not found (HTTP 404)',
      detail:
        rawMessage ||
        (isZh ? '所选文件夹可能已被删除，或本地 Weft 版本较旧。请刷新文件夹列表后重试。' : 'The target folder may have been deleted or your Weft daemon needs updating.'),
      code: code || 'not_found',
      retryable: true,
      openSettings: false,
    }
  }

  if (status === 413) {
    return {
      title: isZh ? '内容体积超出上传上限（HTTP 413）' : 'Payload exceeds upload limit (HTTP 413)',
      detail: isZh
        ? '截图或图片文件过大，请缩小页面内容或改用链接剪藏。'
        : 'The screenshot or image is too large. Try clipping the URL instead.',
      code: code || 'payload_too_large',
      retryable: false,
      openSettings: false,
    }
  }

  if (status >= 500) {
    return {
      title: isZh ? `本地 Weft 服务处理异常（HTTP ${status}）` : `Weft daemon error (HTTP ${status})`,
      detail:
        rawMessage ||
        (isZh ? '本地服务内部出错，请查看 Weft 日志后点击重试。' : 'Internal daemon error. Check Weft logs and retry.'),
      code: code || `http_${status}`,
      retryable: true,
      openSettings: false,
    }
  }

  return {
    title: isZh ? '剪藏操作未能完成' : 'Clip action did not complete',
    detail:
      rawMessage ||
      (isZh ? '发生未知错误，请检查本地 Weft 运行状态后点击重试。' : 'Unexpected error. Verify your local Weft daemon and retry.'),
    code: code || 'unknown_error',
    retryable: true,
    openSettings: false,
  }
}

/**
 * Self-contained DOM collector executed inside the active tab via `chrome.scripting.executeScript`.
 * IMPORTANT: Must not reference any outer variables/imports!
 */
export function collectPageSnapshotInPage() {
  const getMeta = (selector) => {
    const node = document.querySelector(selector)
    return node ? (node.getAttribute('content') || '').trim() : ''
  }

  const pickRoot = () => {
    const selectors = ['article', 'main', '[role="main"]', '#content', '.post-content', '.article-content']
    let best = null
    let bestLen = 0
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const len = (el.innerText || '').trim().length
        if (len > bestLen) {
          best = el
          bestLen = len
        }
      }
      if (bestLen >= 220) break
    }
    return bestLen >= 120 && best ? best : document.body
  }

  const root = pickRoot()
  let html = ''
  if (root) {
    const clone = root.cloneNode(true)
    const stripSelectors = [
      'script',
      'style',
      'noscript',
      'template',
      'svg',
      'iframe',
      'nav',
      'footer',
      'aside',
      'form',
      'button',
      'dialog',
      '[aria-hidden="true"]',
      '[hidden]',
      '[role="navigation"]',
      '[role="banner"]',
      '[role="contentinfo"]',
      '[role="complementary"]',
    ]
    for (const sel of stripSelectors) {
      for (const node of clone.querySelectorAll(sel)) {
        node.remove()
      }
    }
    html = (clone.innerHTML || '').slice(0, 380000)
  }

  const title =
    getMeta('meta[property="og:title"]') ||
    (document.title || '').trim() ||
    (document.querySelector('h1')?.innerText || '').trim() ||
    location.hostname

  const description =
    getMeta('meta[property="og:description"]') || getMeta('meta[name="description"]') || ''

  const selection = (window.getSelection ? window.getSelection().toString() : '').trim()

  return {
    title,
    url: location.href,
    description,
    selection,
    html,
  }
}

/**
 * Self-contained DOM design-token sampler executed inside the active tab via `chrome.scripting.executeScript`.
 * IMPORTANT: Must not reference any outer variables/imports!
 */
export function collectPageDesignTokensInPage() {
  const isVisibleColor = (c) => {
    if (!c) return false
    const s = c.trim().toLowerCase()
    if (s === 'transparent' || s === 'rgba(0, 0, 0, 0)') return false
    const m = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(s)
    if (m && Number.parseFloat(m[1]) < 0.08) return false
    return true
  }

  const firstBg = (els) => {
    for (const el of els) {
      if (!el) continue
      const bg = getComputedStyle(el).backgroundColor
      if (isVisibleColor(bg)) return bg
    }
    return ''
  }

  const body = document.body
  const docEl = document.documentElement
  const bodyStyle = body ? getComputedStyle(body) : getComputedStyle(docEl)

  const bg = firstBg([body, docEl, document.querySelector('main'), document.querySelector('#app'), document.querySelector('#root')]) || 'rgb(255, 255, 255)'
  const ink = isVisibleColor(bodyStyle.color) ? bodyStyle.color : 'rgb(22, 21, 19)'

  const surfaceCandidates = [
    ...document.querySelectorAll('[class*="card"], [class*="surface"], [class*="panel"], article, main, section, header'),
  ].slice(0, 30)
  let surface = ''
  let surfaceAlt = ''
  for (const el of surfaceCandidates) {
    const c = getComputedStyle(el).backgroundColor
    if (!isVisibleColor(c) || c === bg) continue
    if (!surface) {
      surface = c
    } else if (c !== surface && !surfaceAlt) {
      surfaceAlt = c
      break
    }
  }

  const mutedEl = document.querySelector('small, figcaption, time, [class*="muted"], [class*="secondary"], [class*="meta"], footer')
  const inkMuted = mutedEl ? getComputedStyle(mutedEl).color : ''

  let line = ''
  for (const el of document.querySelectorAll('hr, input, button, [class*="card"], table, header, nav')) {
    const st = getComputedStyle(el)
    const bw = Number.parseFloat(st.borderTopWidth) || Number.parseFloat(st.borderBottomWidth) || Number.parseFloat(st.borderLeftWidth)
    if (bw > 0 && isVisibleColor(st.borderTopColor)) {
      line = st.borderTopColor
      break
    }
  }

  const btnCandidates = [
    ...document.querySelectorAll('button[type="submit"], [class*="primary"], button, a[class*="btn"], a[class*="button"]'),
  ].slice(0, 24)
  let primary = ''
  let primaryFg = ''
  for (const el of btnCandidates) {
    const st = getComputedStyle(el)
    if (isVisibleColor(st.backgroundColor) && st.backgroundColor !== bg) {
      primary = st.backgroundColor
      primaryFg = isVisibleColor(st.color) ? st.color : ''
      break
    }
  }

  let accent = ''
  for (const el of document.querySelectorAll('a[href], [class*="accent"], [class*="brand"]')) {
    const st = getComputedStyle(el)
    if (isVisibleColor(st.color) && st.color !== ink && st.color !== bg) {
      accent = st.color
      break
    }
  }

  const colors = []
  const headingFonts = []
  const bodyFonts = [bodyStyle.fontFamily]
  const monoFonts = []
  const radii = []

  for (const el of document.querySelectorAll('h1, h2, h3')) {
    const st = getComputedStyle(el)
    if (st.fontFamily) headingFonts.push(st.fontFamily)
    if (isVisibleColor(st.color)) colors.push({ value: st.color, weight: 3 })
  }
  for (const el of document.querySelectorAll('p, li, main, article')) {
    if (bodyFonts.length >= 10) break
    const st = getComputedStyle(el)
    if (st.fontFamily) bodyFonts.push(st.fontFamily)
  }
  for (const el of document.querySelectorAll('code, pre, kbd, samp')) {
    if (monoFonts.length >= 6) break
    const st = getComputedStyle(el)
    if (st.fontFamily) monoFonts.push(st.fontFamily)
  }

  const sampleNodes = document.querySelectorAll(
    'header, nav, main, article, section, button, a, input, [class*="card"], [class*="btn"], [class*="badge"], [class*="chip"], img',
  )
  let visited = 0
  for (const el of sampleNodes) {
    if (visited >= 140) break
    visited += 1
    const st = getComputedStyle(el)
    if (st.display === 'none' || st.visibility === 'hidden') continue
    if (isVisibleColor(st.backgroundColor)) colors.push({ value: st.backgroundColor, weight: 2 })
    if (isVisibleColor(st.color)) colors.push({ value: st.color, weight: 1 })
    if (Number.parseFloat(st.borderTopWidth) > 0 && isVisibleColor(st.borderTopColor)) {
      colors.push({ value: st.borderTopColor, weight: 1 })
    }
    if (st.borderRadius && st.borderRadius !== '0px') {
      radii.push(st.borderRadius)
    }
  }

  return {
    title: (document.title || location.hostname || 'Web Page').trim(),
    url: location.href,
    bg,
    surface,
    surfaceAlt,
    ink,
    inkMuted,
    line,
    primary,
    primaryFg,
    accent,
    colors,
    headingFonts,
    bodyFonts,
    monoFonts,
    radii,
    spacingUnit: '4px',
  }
}

/**
 * Self-contained in-page image fetcher for authenticated / same-origin images.
 * IMPORTANT: Must not reference any outer variables/imports!
 */
export async function fetchImageInPage(srcUrl) {
  let alt = ''
  try {
    for (const img of document.querySelectorAll('img')) {
      if (img.currentSrc === srcUrl || img.src === srcUrl) {
        alt = (img.alt || img.title || '').trim()
        break
      }
    }
  } catch {
    // ignore DOM lookup errors
  }

  try {
    const res = await fetch(srcUrl, { credentials: 'include' })
    if (!res.ok) return { ok: false, alt }
    const blob = await res.blob()
    if (!blob || blob.size === 0 || blob.size > 14 * 1024 * 1024) {
      return { ok: false, alt }
    }
    const mimeType = blob.type || res.headers.get('content-type') || 'image/png'
    if (!mimeType.startsWith('image/') && mimeType !== 'application/octet-stream') {
      return { ok: false, alt }
    }
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
      reader.onerror = () => reject(new Error('read failed'))
      reader.readAsDataURL(blob)
    })
    return { ok: Boolean(dataUrl), dataUrl, mimeType, alt }
  } catch {
    return { ok: false, alt }
  }
}
