import { INLINE_MATH_SOURCE, parseInlineMath } from './mathSyntax'

export interface MarkdownSection {
  id: string
  level: number
  title: string
  rawMarkdown: string
}

export type WeftEntityKind =
  | 'asset'
  | 'task'
  | 'topic'
  | 'module'
  | 'project'
  | 'prototype'
  | 'tag'
  | 'canvas'
  | 'digest'
export type NonAssetEntityKind = Exclude<WeftEntityKind, 'asset'>

export type InlineWeftToken =
  | { kind: 'text'; value: string }
  | { kind: 'highlight'; value: string; raw: string }
  | { kind: 'wikilink'; target: string; label: string; raw: string }
  | { kind: 'var'; name: string; raw: string }
  | { kind: 'asset'; assetId: string; label?: string; raw: string }
  | {
      kind: 'entity'
      entityKind: NonAssetEntityKind
      entityId: string
      label?: string
      raw: string
    }
  | { kind: 'tag'; tag: string; raw: string }
  | { kind: 'footnote'; id: string; raw: string }
  | { kind: 'math'; formula: string; display: boolean; raw: string }
  /** `\$`: an escaped dollar sign, shown as a literal `$` (kept as one unit so editing round-trips). */
  | { kind: 'dollar'; raw: string }

export type AlertKind = 'NOTE' | 'TIP' | 'IMPORTANT' | 'WARNING' | 'CAUTION'

export const ALERT_META: Record<
  AlertKind,
  { border: string; bg: string; color: string; labelZh: string; labelEn: string }
> = {
  NOTE: {
    border: 'var(--signal-border)',
    bg: 'var(--signal-bg)',
    color: 'var(--signal)',
    labelZh: '说明',
    labelEn: 'NOTE',
  },
  TIP: {
    border: 'var(--ok-border)',
    bg: 'var(--ok-bg)',
    color: 'var(--ok)',
    labelZh: '提示',
    labelEn: 'TIP',
  },
  IMPORTANT: {
    border: 'var(--line-strong)',
    bg: 'var(--bg-rail)',
    color: 'var(--ink)',
    labelZh: '重要',
    labelEn: 'IMPORTANT',
  },
  WARNING: {
    border: 'var(--star-border)',
    bg: 'var(--star-bg)',
    color: 'var(--star)',
    labelZh: '注意',
    labelEn: 'WARNING',
  },
  CAUTION: {
    border: 'var(--danger-border)',
    bg: 'var(--danger-bg)',
    color: 'var(--danger)',
    labelZh: '警示',
    labelEn: 'CAUTION',
  },
}

export interface SyntaxToken {
  type: 'plain' | 'keyword' | 'string' | 'number' | 'comment' | 'key' | 'fn' | 'var'
  text: string
}

export function formatReadableWeftRef(
  kind: WeftEntityKind,
  id: string,
  label?: string,
): string {
  const cleanLabel = (label ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[[\]()]/g, '')
    .trim()
  return `@[${cleanLabel || id}](weft://${kind}/${id})`
}

export function slugifyHeading(title: string, index: number): string {
  const base = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48)
  return base ? `sec-${base}-${index}` : `sec-${index}`
}

export interface HeadingIdCandidate {
  id: string
  level: number
  title: string
  lineIndex?: number
}

/**
 * Resolves each heading block's DOM `id` against whole-document headings so single-block Live
 * renders and multi-block Preview/Split/Share renders stay aligned with `[TOC]` targets.
 */
export function resolveBlockHeadingIds(
  blocks: Array<{ type: string; level?: number; text?: string }>,
  documentHeadings: HeadingIdCandidate[] | undefined,
  lineOffset: number | undefined,
  sectionByTitle: Map<string, { id: string; rawMarkdown: string }>,
): Map<number, string> {
  const map = new Map<number, string>()
  const used = new Set<number>()
  let localHeadingIdx = 0
  const isSingleBlock = blocks.length === 1 && lineOffset !== undefined

  for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
    const blk = blocks[bIdx]
    if (blk?.type !== 'heading') continue
    const title = blk.text ?? ''
    const level = blk.level ?? 1
    let matchedIdx = -1

    if (documentHeadings && documentHeadings.length > 0) {
      if (isSingleBlock) {
        matchedIdx = documentHeadings.findIndex(
          (h, i) => !used.has(i) && h.lineIndex === lineOffset && h.title === title,
        )
        if (matchedIdx === -1) {
          let bestDist = Number.POSITIVE_INFINITY
          documentHeadings.forEach((h, i) => {
            if (used.has(i) || h.title !== title || h.level !== level) return
            const dist = h.lineIndex !== undefined ? Math.abs(h.lineIndex - lineOffset) : i
            if (dist < bestDist) {
              bestDist = dist
              matchedIdx = i
            }
          })
        }
      }
      if (matchedIdx === -1) {
        matchedIdx = documentHeadings.findIndex(
          (h, i) => !used.has(i) && h.level === level && h.title === title,
        )
      }
      if (matchedIdx === -1) {
        matchedIdx = documentHeadings.findIndex((h, i) => !used.has(i) && h.title === title)
      }
    }

    if (matchedIdx !== -1 && documentHeadings) {
      used.add(matchedIdx)
      map.set(bIdx, documentHeadings[matchedIdx]!.id)
    } else {
      map.set(bIdx, sectionByTitle.get(title)?.id ?? slugifyHeading(title, localHeadingIdx))
    }
    localHeadingIdx += 1
  }

  return map
}

export function extractMarkdownSections(markdown: string): MarkdownSection[] {
  if (!markdown) return []
  const lines = markdown.split(/\r?\n/)
  const headings: Array<{ lineIdx: number; level: number; title: string }> = []
  let inFence = false
  let startIdx = 0

  // Skip leading YAML frontmatter block
  if (lines.length >= 3 && lines[0].trim() === '---') {
    for (let k = 1; k < lines.length; k += 1) {
      if (lines[k].trim() === '---') {
        startIdx = k + 1
        break
      }
      if (lines[k].trim() && !/^[a-zA-Z0-9_.\u4e00-\u9fff-]+\s*:/.test(lines[k].trim())) {
        break
      }
    }
  }

  for (let i = startIdx; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const match = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) {
      headings.push({ lineIdx: i, level: match[1].length, title: match[2].trim() })
    }
  }

  return headings.map((h, idx) => {
    let endIdx = lines.length
    for (let j = idx + 1; j < headings.length; j += 1) {
      if (headings[j].level <= h.level) {
        endIdx = headings[j].lineIdx
        break
      }
    }
    return {
      id: slugifyHeading(h.title, idx),
      level: h.level,
      title: h.title,
      rawMarkdown: lines.slice(h.lineIdx, endIdx).join('\n').trim(),
    }
  })
}

const WEFT_ENTITY_KINDS = 'asset|task|topic|module|project|prototype|tag|canvas|digest'

const READABLE_WEFT_REF_RE = new RegExp(
  `^@\\[([^\\]]+)\\]\\(weft:\\/\\/(${WEFT_ENTITY_KINDS})\\/([a-zA-Z0-9_-]+(?:\\.[a-zA-Z0-9_-]+)*)\\)$`,
)

const BARE_WEFT_REF_RE = new RegExp(
  `^weft:\\/\\/(${WEFT_ENTITY_KINDS})\\/([a-zA-Z0-9_-]+(?:\\.[a-zA-Z0-9_-]+)*)$`,
)

/**
 * Obsidian-style `==highlight==`. The delimiters must hug non-space text, so prose such as
 * `a == b == c` is never mistaken for a highlight. Shared with the inline renderer so nested
 * formatting (`==**bold** text==`) resolves with the same rule.
 */
export const HIGHLIGHT_RE_SOURCE = String.raw`==(?!\s)[^=\n]*[^=\s]==`

const INLINE_TOKEN_RE = new RegExp(
  String.raw`(${INLINE_MATH_SOURCE}|${HIGHLIGHT_RE_SOURCE}|\[\[[^\]\n]+\]\]|\[\^[a-zA-Z0-9_-]+\]|\{\{[a-zA-Z0-9_.-]+\}\}|@\[[^\]]+\]\(weft:\/\/(?:${WEFT_ENTITY_KINDS})\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\)|weft:\/\/(?:${WEFT_ENTITY_KINDS})\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*|#[\p{L}\p{N}_](?:[\p{L}\p{N}_:-]{0,46}[\p{L}\p{N}_])?)`,
  'gu',
)

/** Splits `[[target|alias]]` (inner text only) into a trimmed target and display label. */
export function parseWikilinkInner(inner: string): { target: string; label: string } | null {
  const pipe = inner.indexOf('|')
  const target = (pipe === -1 ? inner : inner.slice(0, pipe)).trim()
  if (!target) return null
  const alias = pipe === -1 ? '' : inner.slice(pipe + 1).trim()
  return { target, label: alias || target }
}

const TAG_BOUNDARY_RE = /[\s（(【[：:，,、；;]/u

function isHexColorOrPureNumber(tag: string): boolean {
  if (/^\d+$/.test(tag)) return true
  if (/^[0-9a-fA-F]{6}$/.test(tag) || /^[0-9a-fA-F]{8}$/.test(tag)) return true
  if (
    /^(?:fff|FFF|000|111|222|333|444|555|666|777|888|999|aaa|AAA|bbb|BBB|ccc|CCC|ddd|DDD|eee|EEE)$/.test(
      tag,
    )
  ) {
    return true
  }
  if (/^(?=[0-9a-fA-F]*\d)[0-9a-fA-F]{3,4}$/.test(tag)) return true
  return false
}

function pushTextToken(out: InlineWeftToken[], value: string): void {
  if (!value) return
  const last = out[out.length - 1]
  if (last && last.kind === 'text') {
    last.value += value
  } else {
    out.push({ kind: 'text', value })
  }
}

export function parseInlineWeftTokens(text: string): InlineWeftToken[] {
  if (!text) return []
  const out: InlineWeftToken[] = []
  let lastIndex = 0
  INLINE_TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null = INLINE_TOKEN_RE.exec(text)

  while (match !== null) {
    const raw = match[0]
    if (raw.startsWith('$') && !parseInlineMath(raw)) {
      // Prose about money (`$5 and he has 6$`): the `$` is literal text, so look again one character on.
      INLINE_TOKEN_RE.lastIndex = match.index + 1
      match = INLINE_TOKEN_RE.exec(text)
      continue
    }
    if (match.index > lastIndex) {
      pushTextToken(out, text.slice(lastIndex, match.index))
    }

    if (raw === '\\$') {
      out.push({ kind: 'dollar', raw })
    } else if (raw.startsWith('$')) {
      const math = parseInlineMath(raw)
      if (math) out.push({ kind: 'math', formula: math.formula, display: math.display, raw })
    } else if (raw.startsWith('==') && raw.endsWith('==')) {
      out.push({ kind: 'highlight', value: raw.slice(2, -2), raw })
    } else if (raw.startsWith('[[') && raw.endsWith(']]')) {
      const link = parseWikilinkInner(raw.slice(2, -2))
      if (link) out.push({ kind: 'wikilink', target: link.target, label: link.label, raw })
      else pushTextToken(out, raw)
    } else if (raw.startsWith('[^') && raw.endsWith(']')) {
      const id = raw.slice(2, -1).trim()
      if (id) out.push({ kind: 'footnote', id, raw })
      else pushTextToken(out, raw)
    } else if (raw.startsWith('{{') && raw.endsWith('}}')) {
      out.push({ kind: 'var', name: raw.slice(2, -2), raw })
    } else if (raw.startsWith('@[')) {
      const readable = READABLE_WEFT_REF_RE.exec(raw)
      if (readable) {
        const label = readable[1].trim()
        const entityKind = readable[2] as WeftEntityKind
        const entityId = readable[3]
        if (entityKind === 'asset') {
          out.push({ kind: 'asset', assetId: entityId, label, raw })
        } else {
          out.push({ kind: 'entity', entityKind, entityId, label, raw })
        }
      } else {
        pushTextToken(out, raw)
      }
    } else if (raw.startsWith('weft://')) {
      const bare = BARE_WEFT_REF_RE.exec(raw)
      const prevChar = match.index > 0 ? text[match.index - 1] : ''
      const entityId = bare?.[2] ?? ''
      const insideUnclosedReadable = prevChar === '('
      const incompletePrefix = entityId.endsWith('_') || entityId.length < 4
      if (bare && !insideUnclosedReadable && !incompletePrefix) {
        const entityKind = bare[1] as WeftEntityKind
        if (entityKind === 'asset') {
          out.push({ kind: 'asset', assetId: entityId, raw })
        } else {
          out.push({ kind: 'entity', entityKind, entityId, raw })
        }
      } else {
        pushTextToken(out, raw)
      }
    } else if (raw.startsWith('#')) {
      const prevChar = match.index > 0 ? text[match.index - 1] : ''
      const tagBody = raw.slice(1)
      const validBoundary = prevChar === '' || TAG_BOUNDARY_RE.test(prevChar)
      if (validBoundary && !isHexColorOrPureNumber(tagBody)) {
        out.push({ kind: 'tag', tag: tagBody, raw })
      } else {
        pushTextToken(out, raw)
      }
    } else {
      pushTextToken(out, raw)
    }

    lastIndex = match.index + raw.length
    match = INLINE_TOKEN_RE.exec(text)
  }

  if (lastIndex < text.length) {
    pushTextToken(out, text.slice(lastIndex))
  }
  return out
}

const ALERT_RE = /^\s*\[!([A-Za-z]+)\]([+-])?/

/** Obsidian callout type aliases folded onto the five themed alert kinds. */
const ALERT_KIND_ALIASES: Record<string, AlertKind> = {
  NOTE: 'NOTE',
  INFO: 'NOTE',
  TIP: 'TIP',
  SUCCESS: 'TIP',
  IMPORTANT: 'IMPORTANT',
  WARNING: 'WARNING',
  WARN: 'WARNING',
  CAUTION: 'CAUTION',
  DANGER: 'CAUTION',
}

export interface AlertMarker {
  kind: AlertKind
  /** `+` → collapsible & open, `-` → collapsible & closed, null → always expanded. */
  fold: 'open' | 'closed' | null
  /** Custom Obsidian title (`> [!tip]- Title`); empty when the themed default label applies. */
  title: string
  /** Body markdown following the marker/title line. */
  remainder: string
}

/**
 * Parses a blockquote body that starts with `[!kind]`, `[!kind]+` or `[!kind]-`.
 * - Collapsible markers, or a marker line followed by more lines, treat the rest of the first
 *   line as the Obsidian title.
 * - A lone `> [!TIP] text` line keeps the original GitHub-style meaning: `text` is the body.
 */
export function parseAlertMarker(text: string): AlertMarker | null {
  const m = ALERT_RE.exec(text)
  if (!m) return null
  const kind = ALERT_KIND_ALIASES[m[1].toUpperCase()]
  if (!kind) return null
  const fold = m[2] === '+' ? 'open' : m[2] === '-' ? 'closed' : null
  const rest = text.slice(m[0].length)
  const newline = rest.indexOf('\n')
  const firstLine = (newline === -1 ? rest : rest.slice(0, newline)).trim()
  const after = newline === -1 ? '' : rest.slice(newline + 1)
  if (fold === null && newline === -1) return { kind, fold, title: '', remainder: firstLine }
  return { kind, fold, title: firstLine, remainder: after }
}

const CODE_KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch', 'case',
  'import', 'export', 'from', 'type', 'interface', 'async', 'await', 'true', 'false', 'null',
  'undefined', 'func', 'package', 'struct', 'defer', 'go', 'chan', 'range', 'def', 'class',
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'TABLE', 'INDEX',
])

const SYNTAX_RE =
  /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\{\{[a-zA-Z0-9_.-]+\}\}|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_][a-zA-Z0-9_-]*(?=\s*:)|\b[a-zA-Z_][a-zA-Z0-9_]*\b)/g

export function tokenizeCodeLine(line: string, lang?: string): SyntaxToken[] {
  if (!line) return [{ type: 'plain', text: '' }]
  const isCommentHash = /^(bash|sh|zsh|yaml|yml|python|py|toml|ini)$/i.test(lang ?? '')
  const tokens: SyntaxToken[] = []
  let last = 0
  SYNTAX_RE.lastIndex = 0
  let m: RegExpExecArray | null = SYNTAX_RE.exec(line)
  while (m !== null) {
    if (m.index > last) tokens.push({ type: 'plain', text: line.slice(last, m.index) })
    const tok = m[0]
    const rest = line.slice(m.index + tok.length)
    if (tok.startsWith('//') || (isCommentHash && tok.startsWith('#'))) {
      tokens.push({ type: 'comment', text: tok })
    } else if (tok.startsWith('{{') && tok.endsWith('}}')) {
      tokens.push({ type: 'var', text: tok })
    } else if (tok.startsWith('"') || tok.startsWith("'")) {
      tokens.push({ type: /^\s*:/.test(rest) ? 'key' : 'string', text: tok })
    } else if (/^\d/.test(tok)) {
      tokens.push({ type: 'number', text: tok })
    } else if (/^\s*:/.test(rest)) {
      tokens.push({ type: 'key', text: tok })
    } else if (CODE_KEYWORDS.has(tok)) {
      tokens.push({ type: 'keyword', text: tok })
    } else if (/^\s*\(/.test(rest)) {
      tokens.push({ type: 'fn', text: tok })
    } else {
      tokens.push({ type: 'plain', text: tok })
    }
    last = m.index + tok.length
    m = SYNTAX_RE.exec(line)
  }
  if (last < line.length) tokens.push({ type: 'plain', text: line.slice(last) })
  return tokens
}
