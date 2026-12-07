export interface MarkdownSection {
  id: string
  level: number
  title: string
  rawMarkdown: string
}

export type InlineWeftToken =
  | { kind: 'text'; value: string }
  | { kind: 'var'; name: string; raw: string }
  | { kind: 'asset'; assetId: string; raw: string }

export type AlertKind = 'NOTE' | 'TIP' | 'IMPORTANT' | 'WARNING' | 'CAUTION'

export const ALERT_META: Record<
  AlertKind,
  { border: string; bg: string; color: string; labelZh: string; labelEn: string }
> = {
  NOTE: { border: 'var(--info-border)', bg: 'var(--info-bg)', color: 'var(--info)', labelZh: '说明 NOTE', labelEn: 'NOTE' },
  TIP: { border: 'var(--emerald-border)', bg: 'var(--emerald-bg)', color: 'var(--emerald)', labelZh: '技巧 TIP', labelEn: 'TIP' },
  IMPORTANT: { border: 'var(--pal-violet)', bg: 'var(--pal-violet-bg)', color: 'var(--pal-violet)', labelZh: '重要 IMPORTANT', labelEn: 'IMPORTANT' },
  WARNING: { border: 'var(--amber-border)', bg: 'var(--amber-bg)', color: 'var(--amber)', labelZh: '注意 WARNING', labelEn: 'WARNING' },
  CAUTION: { border: 'var(--danger-border)', bg: 'var(--danger-bg)', color: 'var(--danger)', labelZh: '警示 CAUTION', labelEn: 'CAUTION' },
}

export interface SyntaxToken {
  type: 'plain' | 'keyword' | 'string' | 'number' | 'comment' | 'key' | 'var'
  text: string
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

export function extractMarkdownSections(markdown: string): MarkdownSection[] {
  if (!markdown) return []
  const lines = markdown.split(/\r?\n/)
  const headings: Array<{ lineIdx: number; level: number; title: string }> = []
  let inFence = false

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const match = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line)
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

const INLINE_TOKEN_RE = /(\{\{[a-zA-Z0-9_.-]+\}\}|weft:\/\/asset\/[a-zA-Z0-9_.-]+)/g

export function parseInlineWeftTokens(text: string): InlineWeftToken[] {
  if (!text) return []
  const out: InlineWeftToken[] = []
  let lastIndex = 0
  INLINE_TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null = INLINE_TOKEN_RE.exec(text)
  while (match !== null) {
    if (match.index > lastIndex) {
      out.push({ kind: 'text', value: text.slice(lastIndex, match.index) })
    }
    const raw = match[0]
    if (raw.startsWith('{{') && raw.endsWith('}}')) {
      out.push({ kind: 'var', name: raw.slice(2, -2), raw })
    } else if (raw.startsWith('weft://asset/')) {
      out.push({ kind: 'asset', assetId: raw.slice('weft://asset/'.length), raw })
    }
    lastIndex = match.index + raw.length
    match = INLINE_TOKEN_RE.exec(text)
  }
  if (lastIndex < text.length) {
    out.push({ kind: 'text', value: text.slice(lastIndex) })
  }
  return out
}

const ALERT_RE = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i

export function parseAlertMarker(text: string): { kind: AlertKind; remainder: string } | null {
  const m = ALERT_RE.exec(text)
  if (!m) return null
  return {
    kind: m[1].toUpperCase() as AlertKind,
    remainder: text.slice(m[0].length),
  }
}

const CODE_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'import',
  'export',
  'from',
  'type',
  'interface',
  'async',
  'await',
  'true',
  'false',
  'null',
  'undefined',
  'func',
  'package',
  'struct',
  'def',
  'class',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'UPDATE',
  'DELETE',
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
    if (m.index > last) {
      tokens.push({ type: 'plain', text: line.slice(last, m.index) })
    }
    const tok = m[0]
    if (tok.startsWith('//') || (isCommentHash && tok.startsWith('#'))) {
      tokens.push({ type: 'comment', text: tok })
    } else if (tok.startsWith('{{') && tok.endsWith('}}')) {
      tokens.push({ type: 'var', text: tok })
    } else if (tok.startsWith('"') || tok.startsWith("'")) {
      const rest = line.slice(m.index + tok.length)
      if (/^\s*:/.test(rest)) {
        tokens.push({ type: 'key', text: tok })
      } else {
        tokens.push({ type: 'string', text: tok })
      }
    } else if (/^\d/.test(tok)) {
      tokens.push({ type: 'number', text: tok })
    } else if (/^\s*:/.test(line.slice(m.index + tok.length))) {
      tokens.push({ type: 'key', text: tok })
    } else if (CODE_KEYWORDS.has(tok)) {
      tokens.push({ type: 'keyword', text: tok })
    } else {
      tokens.push({ type: 'plain', text: tok })
    }
    last = m.index + tok.length
    m = SYNTAX_RE.exec(line)
  }
  if (last < line.length) {
    tokens.push({ type: 'plain', text: line.slice(last) })
  }
  return tokens
}
