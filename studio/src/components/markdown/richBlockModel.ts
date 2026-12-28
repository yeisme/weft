// Pure string model behind the Live rich block editor (`LiveRichBlock`).
//
// A rich block is ONE Markdown block seen as a structural prefix per line (`## `, `> `, `  - [ ] `,
// `3. `) plus the inline Markdown of that line. The editing surface shows only the inline part, in
// the document's own typography; the prefix is structure the model owns. Everything here is
// string-in / string-out so every edit (Enter, Backspace, list continuation, marker-safe splits)
// is unit-testable and serialises back to canonical Markdown without a DOM.
import { INLINE_MATH_SOURCE, parseInlineMath, startsDisplayMath } from './mathSyntax'
import { HIGHLIGHT_RE_SOURCE, parseAlertMarker } from './markdownTokens'

/**
 * The inline formats the renderer understands, in match order. `WeftMarkdownInline` renders with
 * this exact source, and the editor tokenises with it too, so what you edit is what is rendered.
 * Math (`$x$`, `$$x$$`, the `\$` escape) comes first on purpose: a formula such as `$a*b + c*d$` must
 * be consumed whole before `*…*` can read its stars as emphasis.
 */
export const INLINE_FMT_SOURCE =
  String.raw`(${HIGHLIGHT_RE_SOURCE}|${INLINE_MATH_SOURCE}|` +
  String.raw`\`[^\`]+\`|!\[[^\]]*\]\((?:weft:\/\/asset\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*|https?:\/\/[^\s)]+)\)|@\[[^\]]+\]\(weft:\/\/(?:asset|task|topic|module|project|prototype|tag|canvas|digest)\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\)|\[!\[[^\]]*\]\([^\s)]+\)\]\([^)]+\)|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*)`

export type RichKind = 'paragraph' | 'heading' | 'quote' | 'ul' | 'ol'

export interface RichLine {
  /** Structural prefix, kept verbatim (indent included). Empty for paragraphs. */
  prefix: string
  /** Inline Markdown of the line. Paragraphs keep their soft line breaks (`\n`) in this one string. */
  text: string
}

export interface RichModel {
  kind: RichKind
  /** Heading level 1–4, 0 otherwise. */
  level: number
  lines: RichLine[]
}

export interface RichEdit {
  draft: string
  /** Caret as an offset into `draft`. */
  caret: number
}

const HEADING_RE = /^([ \t]*#{1,4}[ \t]+)(.*)$/
const QUOTE_RE = /^([ \t]*>[ \t]?)(.*)$/
const UL_RE = /^([ \t]*[-*+][ \t]+(?:\[[ xX]\][ \t]+)?)(.*)$/
const OL_RE = /^([ \t]*\d+\.[ \t]+)(.*)$/
const STANDALONE_ASSET_RE = /^(?:@\[[^\]]+\]\()?weft:\/\/asset\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\)?$/
/** Lines that open another block kind; a paragraph may not contain one after its first line. */
const BLOCK_STARTER_RE =
  /^(#{1,4}\s|```|>\s?|[-*+]\s|\d+\.\s|-{3,}$|\*{3,}$|_{3,}$|:::(?:note|tip|warn|warning)\b|<details(?:\s+open)?\s*>)/i
/** First lines that belong to a dedicated block editor (code, callout, details, rule, asset card; display math via `startsDisplayMath`). */
const DEDICATED_START_RE = /^(```|:::(?:note|tip|warn|warning)\b|<details(?:\s+open)?\s*>|-{3,}$|\*{3,}$|_{3,}$|\[(?:\[toc\]|toc)\]$|\[\^[a-zA-Z0-9_-]+\]:)/i

function isTableSeparator(line: string): boolean {
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

function isBlockStarter(trimmed: string): boolean {
  return BLOCK_STARTER_RE.test(trimmed) || STANDALONE_ASSET_RE.test(trimmed)
}

function matchAll(lines: string[], re: RegExp): RichLine[] | null {
  const out: RichLine[] = []
  for (const line of lines) {
    const m = re.exec(line)
    if (!m) return null
    out.push({ prefix: m[1], text: m[2] })
  }
  return out
}

/**
 * Parses one block's raw Markdown. Returns `null` when the draft is not a single paragraph /
 * heading / quote / list — code, callouts, details, tables, rules, asset cards, alerts and
 * multi-block drafts are edited as Markdown source instead.
 */
export function parseRichBlock(raw: string): RichModel | null {
  const src = raw.replace(/\r\n/g, '\n').replace(/\n+$/, '')
  // An empty block — or one holding only the spaces just typed into it — is a paragraph in waiting.
  if (src.trim() === '') return { kind: 'paragraph', level: 0, lines: [{ prefix: '', text: src.includes('\n') ? '' : src }] }
  const lines = src.split('\n')
  if (lines.some((l) => l.trim() === '')) return null
  const first = lines[0]
  const trimmed = first.trim()
  if (DEDICATED_START_RE.test(trimmed) || STANDALONE_ASSET_RE.test(trimmed) || startsDisplayMath(lines, 0)) return null

  const heading = HEADING_RE.exec(first)
  if (heading) {
    if (lines.length !== 1) return null
    return { kind: 'heading', level: heading[1].replace(/[^#]/g, '').length, lines: [{ prefix: heading[1], text: heading[2] }] }
  }
  if (QUOTE_RE.test(first)) {
    const quoted = matchAll(lines, QUOTE_RE)
    if (!quoted || parseAlertMarker(quoted.map((l) => l.text).join('\n'))) return null
    return { kind: 'quote', level: 0, lines: quoted }
  }
  if (UL_RE.test(first) || OL_RE.test(first)) {
    const ordered = !UL_RE.test(first)
    const items = matchAll(lines, ordered ? OL_RE : UL_RE)
    return items ? { kind: ordered ? 'ol' : 'ul', level: 0, lines: items } : null
  }
  if (lines.length > 1 && (first.includes('|') && isTableSeparator(lines[1]))) return null
  if (lines.slice(1).some((l, k) => isBlockStarter(l.trim()) || startsDisplayMath(lines, k + 1))) return null
  return { kind: 'paragraph', level: 0, lines: [{ prefix: '', text: src }] }
}

export const isRichDraft = (raw: string): boolean => parseRichBlock(raw) !== null

export function serializeRichModel(model: RichModel): string {
  return model.lines.map((l) => l.prefix + l.text).join('\n')
}

/** Kind + level: when this changes the surface must be rebuilt (typing `## ` turns a paragraph into a heading). */
export function richSignature(model: RichModel | null): string {
  return model ? `${model.kind}:${model.level}` : 'source'
}

/** `{{prefix}}` of a task item (`- [ ] `) → `- ` ; no-op for plain items. */
export function bulletOf(prefix: string): string {
  return prefix.replace(/\[[ xX]\][ \t]+$/, '')
}

export function isTaskPrefix(prefix: string): boolean {
  return /\[[ xX]\][ \t]+$/.test(prefix)
}

/** Draft offset → line index + column inside that line's `text`. */
export function locateInModel(model: RichModel, offset: number): { line: number; col: number } {
  let pos = 0
  for (let i = 0; i < model.lines.length; i += 1) {
    const { prefix, text } = model.lines[i]
    const start = pos + prefix.length
    const end = start + text.length
    if (offset <= end || i === model.lines.length - 1) {
      return { line: i, col: Math.max(0, Math.min(text.length, offset - start)) }
    }
    pos = end + 1
  }
  return { line: 0, col: 0 }
}

function lineStartOffset(model: RichModel, line: number): number {
  return model.lines.slice(0, line).reduce((sum, l) => sum + l.prefix.length + l.text.length + 1, 0)
}

export interface InlineToken {
  start: number
  end: number
  raw: string
}

/**
 * Every inline construct of `text`, in order — the ONE scanner behind both the renderer and the
 * editor's caret splitting. A `$…$` span that matches the shape but fails the math rules (prose
 * about money) is not a token: the `$` stays literal and scanning resumes one character later.
 */
export function scanInlineFormats(text: string): InlineToken[] {
  const re = new RegExp(INLINE_FMT_SOURCE, 'g')
  const out: InlineToken[] = []
  let m = re.exec(text)
  while (m !== null) {
    if (m[0].startsWith('$') && !parseInlineMath(m[0])) re.lastIndex = m.index + 1
    else out.push({ start: m.index, end: m.index + m[0].length, raw: m[0] })
    m = re.exec(text)
  }
  return out
}

/** `open` + `inner` + `close`, with edge whitespace moved outside (`** a**` is not emphasis) and empty wrappers dropped. */
export function wrapInline(open: string, inner: string, close = open): string {
  if (inner.trim() === '') return inner
  const lead = inner.length - inner.trimStart().length
  const trail = inner.length - inner.trimEnd().length
  return inner.slice(0, lead) + open + inner.slice(lead, inner.length - trail) + close + inner.slice(inner.length - trail)
}

/**
 * Splits inline Markdown at `p` without ever tearing a construct apart: a caret inside `**bold**`
 * yields `**bo**` + `**ld**`, inside a link `[la](u)` + `[bel](u)`; atoms (asset / entity refs)
 * and marker characters are never split — the caret snaps to the nearest edge instead.
 */
export function splitInlineAt(text: string, p: number): [string, string] {
  const at = Math.max(0, Math.min(text.length, p))
  for (const tok of scanInlineFormats(text)) {
    if (at <= tok.start) break
    if (at >= tok.end) continue
    const { raw, start, end } = tok
    const symmetrical = /^(==|\*\*|~~|\*|`)/.exec(raw)
    if (symmetrical) {
      const open = symmetrical[1]
      const innerStart = start + open.length
      const innerEnd = end - open.length
      if (at <= innerStart) return [text.slice(0, start), text.slice(start)]
      if (at >= innerEnd) return [text.slice(0, end), text.slice(end)]
      const inner = raw.slice(open.length, raw.length - open.length)
      const [a, b] =
        open === '`' ? [inner.slice(0, at - innerStart), inner.slice(at - innerStart)] : splitInlineAt(inner, at - innerStart)
      return [text.slice(0, start) + wrapInline(open, a), wrapInline(open, b) + text.slice(end)]
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw)
    if (link && !raw.startsWith('@[')) {
      const labelStart = start + 1
      const labelEnd = labelStart + link[1].length
      if (at > labelStart && at <= labelEnd) {
        const label = link[1]
        return [
          `${text.slice(0, start)}[${label.slice(0, at - labelStart)}](${link[2]})`,
          `[${label.slice(at - labelStart)}](${link[2]})${text.slice(end)}`,
        ]
      }
    }
    // Atoms, markers and link targets: snap to whichever edge is closer.
    return at - start <= end - at ? [text.slice(0, start), text.slice(start)] : [text.slice(0, end), text.slice(end)]
  }
  return [text.slice(0, at), text.slice(at)]
}

function nextOrderedPrefix(lines: RichLine[], index: number): string {
  const m = /^([ \t]*)(\d+)(\.[ \t]+)$/.exec(lines[index].prefix)
  if (!m) return lines[index].prefix
  const numbers = lines.map((l) => Number(/(\d+)\./.exec(l.prefix)?.[1] ?? 0))
  const allSame = numbers.every((n) => n === numbers[0])
  return `${m[1]}${allSame ? m[2] : Number(m[2]) + 1}${m[3]}`
}

function renumber(lines: RichLine[], from: number): RichLine[] {
  const m = /^([ \t]*)(\d+)(\.[ \t]+)$/.exec(lines[from]?.prefix ?? '')
  if (!m) return lines
  const allSame = lines.every((l) => /(\d+)\./.exec(l.prefix)?.[1] === m[2])
  if (allSame) return lines
  return lines.map((l, i) => {
    if (i <= from) return l
    const lm = /^([ \t]*)\d+(\.[ \t]+)$/.exec(l.prefix)
    return lm ? { ...l, prefix: `${lm[1]}${Number(m[2]) + (i - from)}${lm[2]}` } : l
  })
}

export type EnterResult =
  | { type: 'draft'; edit: RichEdit }
  | { type: 'split'; before: string; after: string }
  | { type: 'none' }

/**
 * What Enter does at draft offset `offset`:
 *  - lists continue with a fresh item (task items start unchecked); Enter on the empty LAST item
 *    leaves the list and starts a paragraph below;
 *  - paragraphs / headings / quotes split into two blocks at the caret (the second is a paragraph).
 */
export function enterInModel(model: RichModel, offset: number): EnterResult {
  const { line, col } = locateInModel(model, offset)
  if (model.kind === 'ul' || model.kind === 'ol') {
    const current = model.lines[line]
    if (current.text.trim() === '') {
      if (line !== model.lines.length - 1) return { type: 'none' }
      return { type: 'split', before: serializeRichModel({ ...model, lines: model.lines.slice(0, line) }), after: '' }
    }
    const [head, tail] = splitInlineAt(current.text, col)
    const prefix = model.kind === 'ol' ? nextOrderedPrefix(model.lines, line) : bulletOf(current.prefix) + (isTaskPrefix(current.prefix) ? '[ ] ' : '')
    const lines = [...model.lines.slice(0, line), { prefix: current.prefix, text: head }, { prefix, text: tail }, ...model.lines.slice(line + 1)]
    const next = model.kind === 'ol' ? renumber(lines, line + 1) : lines
    const draft = serializeRichModel({ ...model, lines: next })
    return { type: 'draft', edit: { draft, caret: lineStartOffset({ ...model, lines: next }, line + 1) + prefix.length } }
  }

  const joined = model.lines.map((l) => l.text).join('\n')
  const joinedOffset = model.lines.slice(0, line).reduce((sum, l) => sum + l.text.length + 1, 0) + col
  const [head, tail] = splitInlineAt(joined, joinedOffset)
  if (head.trim() === '') return { type: 'none' }
  const prefix = model.lines[0].prefix
  const before = model.kind === 'quote' ? head.trimEnd().split('\n').map((l) => prefix + l).join('\n') : prefix + head.trimEnd()
  return { type: 'split', before, after: tail.trimStart() }
}

/** What Backspace does at the very start of a line's text (collapsed caret). `null` → leave it to the browser. */
export function backspaceInModel(model: RichModel, offset: number): RichEdit | 'noop' | null {
  const { line, col } = locateInModel(model, offset)
  if (col !== 0) return null
  const isList = model.kind === 'ul' || model.kind === 'ol'
  if (isList && line > 0) {
    const prev = model.lines[line - 1]
    const lines = [...model.lines.slice(0, line - 1), { prefix: prev.prefix, text: prev.text + model.lines[line].text }, ...model.lines.slice(line + 1)]
    const next = { ...model, lines }
    return { draft: serializeRichModel(next), caret: lineStartOffset(next, line - 1) + prev.prefix.length + prev.text.length }
  }
  if (model.kind === 'paragraph') return null
  if (isList && model.lines.length > 1) return 'noop'
  // Heading / quote / the only list item → plain paragraph.
  const text = model.lines.map((l) => l.text).join('\n')
  return { draft: text, caret: 0 }
}

/** Offset of the first editable character (right after the first line's prefix). */
export function firstTextOffset(model: RichModel): number {
  return model.lines[0].prefix.length
}
