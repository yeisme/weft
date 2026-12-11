import { isMap, isScalar, parse as yamlParse, parseDocument } from 'yaml'

// Notion-style typed properties over a document's leading `--- … ---` YAML block.
//
// Every edit is a LINE-LEVEL PATCH of the original text. Comments, blank lines, unknown or nested
// keys, trailing `# comments`, the line-ending style and the page-presentation keys (`icon`,
// `cover_y`) therefore survive byte for byte — only the lines a property owns are ever rewritten.
//
// Powered by the `yaml` package (`parseDocument` / `parse`) as the structured YAML engine &
// validation fallback for nested structures, multi-line strings, and quoted escapes, while keeping
// Notion-style type inference (`true` → checkbox, `2026-12-11` → date, `[a, b]` → tags, `https://…` → url).

export const PROPERTY_TYPES = ['text', 'number', 'date', 'tags', 'checkbox', 'url'] as const
export type PropertyType = (typeof PROPERTY_TYPES)[number]
/** text / number / date / url → string, tags → string[], checkbox → boolean. */
export type PropertyValue = string | string[] | boolean

/** Page-presentation keys (#25) live in frontmatter but are edited in the cover banner, never as properties. */
export const HIDDEN_FRONTMATTER_KEYS: readonly string[] = ['icon', 'cover_y']

const KEY_CHARS = String.raw`[\p{L}\p{N}_.-]+`
const KEY_LINE_RE = new RegExp(`^(${KEY_CHARS})[ \\t]*:[ \\t]*(.*)$`, 'u')
const KEY_ONLY_RE = new RegExp(`^${KEY_CHARS}$`, 'u')
const NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/
export const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/
const URL_RE = /^https?:\/\/\S*$/i
/** Keys YAML authors always write as lists, even with a single scalar value. */
const LIST_KEYS = new Set(['tags', 'tag', 'aliases', 'alias', 'categories', 'keywords'])
const RESERVED_WORD_RE = /^(?:null|~|yes|no|on|off|true|false)$/i

export interface YamlProperty {
  key: string
  type: PropertyType
  value: PropertyValue
  hidden: boolean
  /** Nested map, block scalar or flow map: shown read-only and preserved verbatim. */
  opaque: boolean
  /** Raw text after `key:` for opaque entries (what a read-only row displays). */
  display: string
  /** `[start, end)` line range inside the document lines. */
  start: number
  end: number
  /** How a list is written, so an edit keeps the author's style. */
  style: 'inline' | 'block'
  /** Indent + trailing `# comment` that an edit re-appends untouched. */
  indent: string
  trail: string
}

export interface ParsedFrontmatter {
  present: boolean
  eol: '\n' | '\r\n'
  lines: string[]
  /** Index of the closing `---` line, or -1. */
  end: number
  properties: YamlProperty[]
}

/** True when `line` continues the key above it (indented scalar / sequence item / `- item` at column 0). */
function isContinuation(line: string): boolean {
  return /^[ \t]+\S/.test(line) || /^-(?:\s|$)/.test(line)
}

/**
 * Index of the closing fence of a leading YAML block, or -1 when the document has none. The block
 * is only frontmatter when every line is a blank, a `#` comment, a `key: value`, or a continuation
 * of an earlier key — so `---` horizontal rules around prose are never mistaken for it.
 */
export function findFrontmatterEnd(lines: readonly string[]): number {
  if (lines.length < 3 || lines[0].trim() !== '---') return -1
  let hasEntry = false
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]
    const trimmed = line.trim()
    if (trimmed === '---') return hasEntry ? i : -1
    if (!trimmed || trimmed.startsWith('#')) continue
    if (KEY_LINE_RE.test(trimmed)) {
      hasEntry = true
      continue
    }
    if (hasEntry && isContinuation(line)) continue
    return -1
  }
  return -1
}

function splitInlineComment(raw: string): { value: string; trail: string } {
  let quote = ''
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (quote) {
      if (ch === '\\' && quote === '"') i += 1
      else if (ch === quote) quote = ''
      continue
    }
    if ((ch === '"' || ch === "'") && (i === 0 || /[\s[,{]/.test(raw[i - 1]))) {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      const value = raw.slice(0, i).trimEnd()
      return { value, trail: raw.slice(value.length) }
    }
  }
  const value = raw.trimEnd()
  return { value, trail: raw.slice(value.length) }
}

function unquoteScalar(raw: string): { text: string; quoted: boolean } {
  const v = raw.trim()
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      const parsed = yamlParse(v)
      if (typeof parsed === 'string') return { text: parsed, quoted: true }
    } catch {
      // Fall back to basic escape decoding when YAML scalar has partial quotes.
    }
    const text = v.slice(1, -1).replace(/\\(["\\nt])/g, (_m, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
    return { text, quoted: true }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return { text: v.slice(1, -1).replace(/''/g, "'"), quoted: true }
  }
  return { text: v, quoted: false }
}

function quoteScalar(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')
  return `"${escaped}"`
}

/** Plain text that would not read back as the same string (or would break the line) must be quoted. */
function needsQuotes(text: string): boolean {
  if (text === '') return false
  return (
    text !== text.trim() ||
    /^[[\]{}>|*&!%@`"'#,?:-]/.test(text) ||
    /: |\s#|[\n\t]/.test(text) ||
    text.endsWith(':') ||
    RESERVED_WORD_RE.test(text) ||
    NUMBER_RE.test(text) ||
    DATE_RE.test(text) ||
    URL_RE.test(text)
  )
}

function formatText(text: string): string {
  return needsQuotes(text) ? quoteScalar(text) : text
}

function formatListItem(item: string): string {
  return item === '' || /[,[\]{}"'#]|: |^\s|\s$|^[>|*&!%@`?:-]/.test(item) ? quoteScalar(item) : item
}

/** Splits `a, "b, c", d` on top-level commas, honouring quotes. */
function splitFlowItems(inner: string): string[] | null {
  const items: string[] = []
  let current = ''
  let quote = ''
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (quote) {
      current += ch
      if (ch === '\\' && quote === '"' && i + 1 < inner.length) {
        i += 1
        current += inner[i]
      } else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
    } else if (ch === '[' || ch === '{') {
      return null // nested structures are not editable as a flat tag list
    } else if (ch === ',') {
      items.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim() || items.length > 0) items.push(current)
  return items.map((item) => unquoteScalar(item).text).filter((item) => item !== '')
}

function inferScalar(rawText: string, key: string): { type: PropertyType; value: PropertyValue } {
  const { text, quoted } = unquoteScalar(rawText)
  if (!quoted && LIST_KEYS.has(key.toLowerCase())) {
    return { type: 'tags', value: text ? text.split(',').map((t) => t.trim()).filter(Boolean) : [] }
  }
  // Quoting is how text stays text — even text that looks like a number, a date or a URL.
  if (quoted) return { type: 'text', value: text }
  if (/^(?:true|false)$/i.test(text)) return { type: 'checkbox', value: text.toLowerCase() === 'true' }
  if (NUMBER_RE.test(text)) return { type: 'number', value: text }
  if (DATE_RE.test(text)) return { type: 'date', value: text }
  if (URL_RE.test(text)) return { type: 'url', value: text }
  return { type: 'text', value: text }
}

function parseEntry(
  lines: string[],
  start: number,
  limit: number,
  yamlDoc?: ReturnType<typeof parseDocument> | null,
): YamlProperty | null {
  const line = lines[start]
  if (/^\s/.test(line)) return null
  const m = KEY_LINE_RE.exec(line)
  if (!m) return null
  const key = m[1]
  let end = start + 1
  while (end < limit && isContinuation(lines[end])) end += 1
  const children = lines.slice(start + 1, end)
  const { value: inlineRaw, trail } = splitInlineComment(m[2])
  const base = {
    key,
    hidden: HIDDEN_FRONTMATTER_KEYS.includes(key),
    start,
    end,
    trail,
  }
  const opaque = (display: string): YamlProperty => ({
    ...base, type: 'text', value: display, opaque: true, display, style: 'inline', indent: '',
  })

  if (children.length > 0) {
    if (inlineRaw === '|' || inlineRaw === '>' || inlineRaw === '|-' || inlineRaw === '>-') {
      const astNode = yamlDoc?.get(key, true)
      const textVal = isScalar(astNode) && typeof astNode.value === 'string'
        ? astNode.value
        : children.map((c) => c.trimStart()).join('\n')
      return opaque(textVal.trimEnd())
    }
    if (inlineRaw !== '' || !children.every((c) => /^\s*-(?:\s|$)/.test(c))) {
      const astNode = yamlDoc?.get(key, true)
      if (isMap(astNode)) {
        return opaque(inlineRaw || JSON.stringify(astNode.toJSON()))
      }
      return opaque(inlineRaw)
    }
    const items = children.map((c) => splitInlineComment(c.replace(/^\s*-\s*/, '')).value)
    if (items.some((item) => !unquoteScalar(item).quoted && /: /.test(item))) return opaque(inlineRaw)
    const indent = /^(\s*)-/.exec(children[0])?.[1] ?? ''
    return {
      ...base,
      type: 'tags',
      value: items.map((item) => unquoteScalar(item).text),
      opaque: false,
      display: '',
      style: 'block',
      indent,
    }
  }

  if (inlineRaw.startsWith('[') && inlineRaw.endsWith(']')) {
    const items = splitFlowItems(inlineRaw.slice(1, -1))
    if (!items) return opaque(inlineRaw)
    return { ...base, type: 'tags', value: items, opaque: false, display: '', style: 'inline', indent: '' }
  }
  if (/^[{|>&*!]/.test(inlineRaw)) return opaque(inlineRaw)

  const inferred = inferScalar(inlineRaw, key)
  return { ...base, ...inferred, opaque: false, display: inlineRaw, style: 'inline', indent: '' }
}

export function parseFrontmatter(markdown: string): ParsedFrontmatter {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n'
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const end = findFrontmatterEnd(lines)
  const properties: YamlProperty[] = []
  if (end !== -1) {
    let yamlDoc: ReturnType<typeof parseDocument> | null = null
    try {
      yamlDoc = parseDocument(lines.slice(1, end).join('\n'))
    } catch {
      // Fallback to line-level parser when YAML block is unparseable.
    }
    const seen = new Set<string>()
    for (let i = 1; i < end; ) {
      const entry = parseEntry(lines, i, end, yamlDoc)
      if (entry && !seen.has(entry.key)) {
        seen.add(entry.key)
        properties.push(entry)
      }
      i = entry ? entry.end : i + 1
    }
  }
  return { present: end !== -1, eol, lines, end, properties }
}

/** Validates leading YAML frontmatter syntax via `yaml` `parseDocument`. */
export function validateFrontmatterYaml(markdown: string): { valid: boolean; errors: string[] } {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const end = findFrontmatterEnd(lines)
  if (end === -1) return { valid: true, errors: [] }
  const doc = parseDocument(lines.slice(1, end).join('\n'))
  return {
    valid: doc.errors.length === 0,
    errors: doc.errors.map((e) => e.message),
  }
}

/** Parses leading YAML frontmatter into a plain JS object via `yaml` `parse`. */
export function parseFrontmatterObject(markdown: string): Record<string, unknown> {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const end = findFrontmatterEnd(lines)
  if (end === -1) return {}
  try {
    const parsed = yamlParse(lines.slice(1, end).join('\n'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/** Visible properties of a document (the presentation keys are filtered out). */
export function listProperties(markdown: string): YamlProperty[] {
  return parseFrontmatter(markdown).properties.filter((p) => !p.hidden)
}

/** `[a, b]` / `true` / `12` — how the legacy badge strip and the Document tab show a value. */
export function displayValue(prop: YamlProperty): string {
  if (prop.opaque) return prop.display
  if (prop.type === 'tags') return `[${(prop.value as string[]).join(', ')}]`
  if (prop.type === 'checkbox') return prop.value ? 'true' : 'false'
  return String(prop.value)
}

/** Visible `key: value` pairs of a leading YAML block (`lines` starts with the opening fence). */
export function listFrontmatterEntries(lines: string[]): Array<{ key: string; value: string }> {
  return parseFrontmatter(lines.join('\n'))
    .properties.filter((p) => !p.hidden)
    .map((p) => ({ key: p.key, value: displayValue(p) }))
}

export function isValidPropertyKey(key: string): boolean {
  return KEY_ONLY_RE.test(key) && !HIDDEN_FRONTMATTER_KEYS.includes(key)
}

/** Property names are YAML keys: whitespace becomes `_`, characters YAML would choke on are dropped. */
export function sanitizePropertyKey(input: string): string {
  return input.trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_.-]/gu, '')
}

/** `property`, `property_2`, … — the first key the document does not use yet. */
export function nextPropertyKey(markdown: string, base = 'property'): string {
  const used = new Set(parseFrontmatter(markdown).properties.map((p) => p.key))
  if (!used.has(base) && !HIDDEN_FRONTMATTER_KEYS.includes(base)) return base
  for (let n = 2; ; n += 1) {
    if (!used.has(`${base}_${n}`)) return `${base}_${n}`
  }
}

function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Canonical empty value for a freshly created property of `type`. */
export function defaultValueFor(type: PropertyType, now = new Date()): PropertyValue {
  switch (type) {
    case 'tags':
      return []
    case 'checkbox':
      return false
    case 'number':
      return '0'
    case 'date':
      return localToday(now)
    case 'url':
      return 'https://'
    default:
      return ''
  }
}

/** Converts a value between types the way Notion does: keep what survives, drop what cannot. */
export function convertValue(value: PropertyValue, from: PropertyType, to: PropertyType): PropertyValue {
  const asText = Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? String(value) : value
  switch (to) {
    case 'text':
      return asText
    case 'number': {
      const n = Number.parseFloat(asText)
      return Number.isFinite(n) ? String(n) : ''
    }
    case 'date': {
      if (DATE_RE.test(asText)) return asText
      const ms = Date.parse(asText)
      return asText && !Number.isNaN(ms) ? localToday(new Date(ms)) : ''
    }
    case 'tags':
      return Array.isArray(value)
        ? value
        : asText
            .split(/[,，、]/)
            .map((t) => t.trim())
            .filter(Boolean)
    case 'checkbox':
      return from === 'checkbox' ? value : /^(?:true|yes|on|1|✓|是)$/i.test(asText.trim())
    case 'url':
      if (URL_RE.test(asText)) return asText
      return asText.trim() ? `https://${asText.trim().replace(/^\/+/, '')}` : ''
  }
}

function formatLines(prop: Pick<YamlProperty, 'key' | 'style' | 'indent' | 'trail'>, type: PropertyType, value: PropertyValue): string[] {
  const { key, trail } = prop
  if (type === 'tags') {
    const items = (Array.isArray(value) ? value : [String(value)]).map((t) => t.replace(/^#/, '').trim()).filter(Boolean)
    if (prop.style === 'block' && items.length > 0) {
      return [`${key}:${trail}`, ...items.map((item) => `${prop.indent}- ${formatListItem(item)}`)]
    }
    return [`${key}: [${items.map(formatListItem).join(', ')}]${trail}`]
  }
  let rendered: string
  if (type === 'checkbox') rendered = value === true || value === 'true' ? 'true' : 'false'
  else if (type === 'number') rendered = String(value).trim()
  else if (type === 'date' || type === 'url') rendered = String(value).trim()
  // `tags: ui` reads back as a list, so text on a list-ish key is always quoted to stay text.
  else rendered = LIST_KEYS.has(key.toLowerCase()) ? quoteScalar(String(value)) : formatText(String(value))
  return [rendered === '' ? `${key}:${trail}` : `${key}: ${rendered}${trail}`]
}

function join(parsed: ParsedFrontmatter, lines: string[]): string {
  return lines.join(parsed.eol)
}

function withBlock(parsed: ParsedFrontmatter, bodyLines: string[]): string {
  const rest = parsed.present ? parsed.lines.slice(parsed.end + 1) : parsed.lines
  if (bodyLines.every((l) => l.trim() === '')) {
    // Nothing left to keep: drop the fences and the blank separator that followed them.
    return join(parsed, parsed.present && rest[0]?.trim() === '' ? rest.slice(1) : rest)
  }
  const gap = parsed.present ? [] : ['']
  return join(parsed, ['---', ...bodyLines, '---', ...gap, ...rest])
}

function bodyOf(parsed: ParsedFrontmatter): string[] {
  return parsed.present ? parsed.lines.slice(1, parsed.end) : []
}

/** Index in the YAML body right after the last non-blank line (new keys land there). */
function appendIndex(body: string[]): number {
  let last = body.length
  while (last > 0 && body[last - 1].trim() === '') last -= 1
  return last
}

/** Sets (or creates) property `key`. Returns the input untouched when nothing would change. */
export function setProperty(markdown: string, key: string, value: PropertyValue, type?: PropertyType): string {
  const parsed = parseFrontmatter(markdown)
  const body = bodyOf(parsed)
  const prop = parsed.properties.find((p) => p.key === key)
  if (prop?.opaque) return markdown
  const nextType = type ?? prop?.type ?? inferScalar(typeof value === 'string' ? value : '', key).type
  const lines = formatLines(prop ?? { key, style: 'inline', indent: '  ', trail: '' }, nextType, value)
  if (prop) {
    const next = [...body.slice(0, prop.start - 1), ...lines, ...body.slice(prop.end - 1)]
    return next.join('\n') === body.join('\n') ? markdown : withBlock(parsed, next)
  }
  const at = appendIndex(body)
  return withBlock(parsed, [...body.slice(0, at), ...lines, ...body.slice(at)])
}

export function addProperty(markdown: string, key: string, type: PropertyType = 'text', now = new Date()): string {
  if (!isValidPropertyKey(key) || parseFrontmatter(markdown).properties.some((p) => p.key === key)) return markdown
  return setProperty(markdown, key, defaultValueFor(type, now), type)
}

export function removeProperty(markdown: string, key: string): string {
  const parsed = parseFrontmatter(markdown)
  const prop = parsed.properties.find((p) => p.key === key)
  if (!prop || prop.hidden) return markdown
  const body = bodyOf(parsed)
  return withBlock(parsed, [...body.slice(0, prop.start - 1), ...body.slice(prop.end - 1)])
}

export function renameProperty(markdown: string, from: string, to: string): string {
  if (from === to || !isValidPropertyKey(to)) return markdown
  const parsed = parseFrontmatter(markdown)
  const prop = parsed.properties.find((p) => p.key === from)
  if (!prop || prop.hidden || parsed.properties.some((p) => p.key === to)) return markdown
  const lines = parsed.lines.slice()
  lines[prop.start] = `${to}${lines[prop.start].slice(lines[prop.start].indexOf(':'))}`
  return join(parsed, lines)
}

/** Rewrites property `key` into `type`'s canonical form, converting what the old value allows. */
export function changePropertyType(markdown: string, key: string, type: PropertyType): string {
  const prop = parseFrontmatter(markdown).properties.find((p) => p.key === key)
  if (!prop || prop.hidden || prop.opaque || prop.type === type) return markdown
  return setProperty(markdown, key, convertValue(prop.value, prop.type, type), type)
}

