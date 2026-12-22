// Zero-dependency pure-TS magazine-grade GFM & dynamic block parser
import { matchDisplayMath, startsDisplayMath } from './mathSyntax'
import { isMdxUiRootLine } from './mdxGenerativeUi'
import { sourceAt, isUiLanguage } from './uiSource'
import { plainUiMarkdown } from './uiDocument'
import { parseAlertMarker, slugifyHeading, type AlertKind } from './markdownTokens'
import { findFrontmatterEnd, HIDDEN_FRONTMATTER_KEYS, listFrontmatterEntries } from './yamlFrontmatter'

export { HIDDEN_FRONTMATTER_KEYS }

export interface FrontmatterEntry {
  key: string
  value: string
}

export type CalloutKind = 'note' | 'tip' | 'warn'

export interface MdListItem {
  text: string
  checked?: boolean
  lineIndex: number
}

export type MdBlock =
  | { type: 'frontmatter'; entries: FrontmatterEntry[] }
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'code'; language: string; code: string; unclosed?: boolean; sourceLine?: number }
  | { type: 'mdx_ui'; source: string; sourceLine: number; unclosed?: boolean }
  // Display math `$$ … $$` (§4.1); `formula` is the trimmed TeX between the delimiters.
  | { type: 'math'; formula: string }
  | { type: 'hr' }
  | { type: 'blockquote'; text: string }
  | {
      // GitHub alert / Obsidian callout: `> [!tip] ...`, collapsible via `+` (open) / `-` (closed)
      type: 'alert'
      kind: AlertKind
      fold: 'open' | 'closed' | null
      title: string
      body: string
    }
  | { type: 'callout'; kind: CalloutKind; title?: string; body: string }
  | { type: 'details'; summary: string; body: string }
  | { type: 'asset_card'; assetId: string; label?: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'list'; ordered: boolean; start?: number; items: MdListItem[] }
  | { type: 'toc' }
  | { type: 'footnotes'; items: Array<{ id: string; text: string }> }
  | { type: 'paragraph'; text: string }

export interface MarkdownStats {
  words: number
  cjkChars: number
  totalUnits: number
  readingMinutes: number
  tasksTotal: number
  tasksDone: number
}

const STANDALONE_ASSET_RE = /^weft:\/\/asset\/([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)$/
const STANDALONE_READABLE_ASSET_RE =
  /^@\[([^\]]+)\]\(weft:\/\/asset\/([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)\)$/
const CALLOUT_START_RE = /^:::(note|tip|warn|warning)(?:\s+(.*))?$/i
const DETAILS_OPEN_RE = /^<details(?:\s+open)?\s*>$/i
const TOC_MARKER_RE = /^\[(?:\[toc\]|toc)\]$/i
const FOOTNOTE_DEF_RE = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

/**
 * The leading YAML block, when the shared detector (`findFrontmatterEnd`) accepts it. Block lists,
 * indented continuations and comments count as YAML, so `tags:\n  - a` is frontmatter here exactly
 * as it is for the Live editor and the Properties panel; the presentation keys stay hidden.
 */
function parseLeadingFrontmatter(
  lines: string[],
): { entries: FrontmatterEntry[]; nextIndex: number } | null {
  const end = findFrontmatterEnd(lines)
  if (end === -1) return null
  return { entries: listFrontmatterEntries(lines.slice(0, end + 1)), nextIndex: end + 1 }
}

function isBlockStarter(trimmed: string): boolean {
  return (
    /^(#{1,4}\s|```|~~~|>\s?|[-*+]\s|\d+\.\s|-{3,}$|\*{3,}$|:::(?:note|tip|warn|warning)\b|<details(?:\s+open)?\s*>)/i.test(
      trimmed,
    ) ||
    TOC_MARKER_RE.test(trimmed) ||
    FOOTNOTE_DEF_RE.test(trimmed) ||
    STANDALONE_ASSET_RE.test(trimmed) ||
    STANDALONE_READABLE_ASSET_RE.test(trimmed) ||
    isMdxUiRootLine(trimmed)
  )
}

export function parseMarkdownBlocks(markdown: string, lineOffset = 0): MdBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: MdBlock[] = []
  let i = 0

  if (lineOffset === 0) {
    const fm = parseLeadingFrontmatter(lines)
    if (fm) {
      blocks.push({ type: 'frontmatter', entries: fm.entries })
      i = fm.nextIndex
    }
  }

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    const source = sourceAt(lines, i)
    if (source) {
      const state = source.unclosed ? { unclosed: true } : {}
      if (source.inline) {
        blocks.push({ type: 'mdx_ui', sourceLine: i, source: source.code, ...state })
      } else {
        const language = /^(?:`+|~+)\s*([^\s`~]*)/.exec(trimmed)?.[1] ?? ''
        blocks.push({ type: 'code', language, code: source.code,
          ...(isUiLanguage(source.lang) ? { sourceLine: i } : {}), ...state })
      }
      i = source.end + 1
      continue
    }

    // Display math: `$$ x $$` or a block fenced by `$$` lines (an unclosed opener stays a paragraph)
    const math = matchDisplayMath(lines, i)
    if (math) {
      blocks.push({ type: 'math', formula: math.formula })
      i = math.end + 1
      continue
    }

    // Semantic Callout block (:::note / :::tip / :::warn ... :::)
    const calloutMatch = CALLOUT_START_RE.exec(trimmed)
    if (calloutMatch) {
      const rawKind = calloutMatch[1].toLowerCase()
      const kind: CalloutKind = rawKind === 'warning' ? 'warn' : (rawKind as CalloutKind)
      const title = calloutMatch[2]?.trim() || undefined
      const buf: string[] = []
      i += 1
      while (i < lines.length && lines[i].trim() !== ':::') {
        buf.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push({ type: 'callout', kind, title, body: buf.join('\n').trim() })
      continue
    }

    // Collapsible <details><summary>...</summary>...</details>
    if (DETAILS_OPEN_RE.test(trimmed) || /^<details(?:\s+open)?\s*>.*<\/details>\s*$/i.test(trimmed)) {
      const rawBuf: string[] = []
      if (/<\/details>\s*$/i.test(trimmed)) {
        rawBuf.push(trimmed)
        i += 1
      } else {
        rawBuf.push(line)
        i += 1
        while (i < lines.length && !/<\/details>\s*$/i.test(lines[i].trim())) {
          rawBuf.push(lines[i])
          i += 1
        }
        if (i < lines.length) {
          rawBuf.push(lines[i])
          i += 1
        }
      }
      const joined = rawBuf
        .join('\n')
        .replace(/^<details(?:\s+open)?\s*>/i, '')
        .replace(/<\/details>\s*$/i, '')
        .trim()
      const sumMatch = /<summary>([\s\S]*?)<\/summary>/i.exec(joined)
      const summary = sumMatch ? sumMatch[1].trim() : 'Details'
      const body = sumMatch ? joined.replace(sumMatch[0], '').trim() : joined
      blocks.push({ type: 'details', summary, body })
      continue
    }

    // Standalone @[Title](weft://asset/<id>) or bare weft://asset/<id> line -> horizontal visual asset preview card
    const standaloneReadable = STANDALONE_READABLE_ASSET_RE.exec(trimmed)
    if (standaloneReadable) {
      blocks.push({
        type: 'asset_card',
        assetId: standaloneReadable[2],
        label: standaloneReadable[1].trim(),
      })
      i += 1
      continue
    }

    const standaloneAsset = STANDALONE_ASSET_RE.exec(trimmed)
    if (standaloneAsset) {
      blocks.push({ type: 'asset_card', assetId: standaloneAsset[1] })
      i += 1
      continue
    }

    // Dynamic [TOC] / [[toc]] marker
    if (TOC_MARKER_RE.test(trimmed)) {
      blocks.push({ type: 'toc' })
      i += 1
      continue
    }

    // Footnote definitions (`[^id]: text`, coalescing consecutive definitions)
    if (FOOTNOTE_DEF_RE.test(trimmed)) {
      const items: Array<{ id: string; text: string }> = []
      while (i < lines.length) {
        const fnMatch = FOOTNOTE_DEF_RE.exec(lines[i].trim())
        if (!fnMatch) break
        const id = fnMatch[1]
        const textParts = [fnMatch[2].trim()]
        i += 1
        while (i < lines.length && /^(?: {2,}|\t)\S/.test(lines[i])) {
          textParts.push(lines[i].trim())
          i += 1
        }
        items.push({ id, text: textParts.join(' ') })
        // Skip single blank line between consecutive footnote definitions
        if (i + 1 < lines.length && !lines[i].trim() && FOOTNOTE_DEF_RE.test(lines[i + 1].trim())) {
          i += 1
        }
      }
      blocks.push({ type: 'footnotes', items })
      continue
    }

    // Heading
    const heading = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(trimmed)
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1].length as 1 | 2 | 3 | 4,
        text: heading[2].trim(),
      })
      i += 1
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i += 1
      continue
    }

    // GFM Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]))
        i += 1
      }
      blocks.push({ type: 'table', headers, rows })
      continue
    }

    // Blockquote (promoted to an alert block when it opens with `[!kind]`, `[!kind]+` or `[!kind]-`)
    if (trimmed.startsWith('>')) {
      const buf: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        buf.push(lines[i].trim().replace(/^>\s?/, ''))
        i += 1
      }
      const text = buf.join('\n')
      const alert = parseAlertMarker(text)
      if (alert) {
        blocks.push({
          type: 'alert',
          kind: alert.kind,
          fold: alert.fold,
          title: alert.title,
          body: alert.remainder,
        })
      } else {
        blocks.push({ type: 'blockquote', text })
      }
      continue
    }

    // Unordered or task list (preserves original 0-based lineIndex)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: MdListItem[] = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const body = lines[i].trim().replace(/^[-*+]\s+/, '')
        const task = /^\[(x|X| )\](?:\s+(.*))?$/.exec(body)
        if (task) {
          items.push({
            text: task[2] ?? '',
            checked: task[1].toLowerCase() === 'x',
            lineIndex: lineOffset + i,
          })
        } else {
          items.push({ text: body, lineIndex: lineOffset + i })
        }
        i += 1
      }
      blocks.push({ type: 'list', ordered: false, items })
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const startMatch = /^(\d+)\.\s+/.exec(trimmed)
      const start = startMatch ? Number.parseInt(startMatch[1], 10) : 1
      const items: MdListItem[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push({
          text: lines[i].trim().replace(/^\d+\.\s+/, ''),
          lineIndex: lineOffset + i,
        })
        i += 1
      }
      blocks.push({ type: 'list', ordered: true, start: Number.isFinite(start) ? start : 1, items })
      continue
    }

    // Paragraph
    const pBuf: string[] = [line]
    i += 1
    while (i < lines.length && lines[i].trim() && !isBlockStarter(lines[i].trim()) && !startsDisplayMath(lines, i)) {
      pBuf.push(lines[i])
      i += 1
    }
    blocks.push({ type: 'paragraph', text: pBuf.join('\n') })
  }

  return blocks
}

export interface DocFrontmatterValue {
  icon?: string
  coverY?: number
}

/** Reads the page-presentation keys (#25) from leading YAML frontmatter; missing → `undefined`. */
export function readDocFrontmatter(markdown: string): DocFrontmatterValue {
  if (!markdown.startsWith('---')) return {}
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const out: DocFrontmatterValue = {}
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (trimmed === '---') break
    if (trimmed.startsWith('#') || !trimmed) continue
    const m = /^([a-zA-Z0-9_.\u4e00-\u9fff-]+)\s*:\s*(.*)$/.exec(trimmed)
    if (!m) continue
    if (m[1].trim() === 'icon') out.icon = m[2].trim().replace(/^["']|["']$/g, '')
    if (m[1].trim() === 'cover_y') {
      const n = Number.parseInt(m[2].trim(), 10)
      if (!Number.isNaN(n)) out.coverY = Math.min(100, Math.max(0, n))
    }
  }
  return out
}

/**
 * Sets (or removes, with `undefined`) one page-presentation key. Creates frontmatter when the
 * document has none and preserves every other key, line ending and ordering. Translation flows
 * already protect frontmatter keys, so bilingual editions keep `icon` / `cover_y` untouched.
 */
export function writeDocFrontmatterValue(
  markdown: string,
  key: 'icon' | 'cover_y',
  value: string | number | undefined,
): string {
  const hasCRLF = markdown.includes('\r\n')
  const nl = hasCRLF ? '\r\n' : '\n'
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const rendered = value === undefined ? undefined : `${key}: ${String(value)}`
  if (lines[0]?.trim() !== '---') {
    if (rendered === undefined) return markdown
    return ['---', rendered, '---', '', ...lines].join(nl)
  }
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---')
  if (end === -1) {
    if (rendered === undefined) return markdown
    return ['---', rendered, '---', '', ...lines].join(nl)
  }
  const body = lines.slice(1, end)
  const keyRe = new RegExp(`^\\s*${key}\\s*:`)
  const at = body.findIndex((l) => keyRe.test(l))
  if (rendered === undefined) {
    if (at === -1) return markdown
    body.splice(at, 1)
  } else if (at === -1) body.push(rendered)
  else body[at] = rendered
  return ['---', ...body, '---', ...lines.slice(end + 1)].join(nl)
}

export function toggleMarkdownTaskAtLine(
  markdown: string,
  lineIndex: number,
  nextChecked: boolean,
): string {
  const hasCRLF = markdown.includes('\r\n')
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  if (lineIndex < 0 || lineIndex >= lines.length) return markdown
  const target = lines[lineIndex]
  const replaced = target.replace(/^(\s*[-*+]\s+)\[(x|X| )\](\s*)/, `$1[${nextChecked ? 'x' : ' '}]$3`)
  if (replaced === target) return markdown
  lines[lineIndex] = replaced
  return lines.join(hasCRLF ? '\r\n' : '\n')
}

export function stripMarkdownToPlainText(markdown: string, locale = 'zh-CN'): string {
  return plainUiMarkdown(markdown, locale)
    .replace(/\r\n/g, '\n')
    .replace(/^---\n[\s\S]*?\n---\n?/, '')
    .replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, '$1')
    .replace(/^:::(?:note|tip|warn|warning)(?:\s+.*)?$/gim, '')
    .replace(/^:::$/gm, '')
    .replace(/<\/?(?:details|summary)(?:\s+open)?>/gi, '')
    .replace(/@\[([^\]]+)\]\(weft:\/\/(?:asset|task|topic|module|project|prototype|tag|canvas|digest)\/[^)]+\)/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[\[([^\]|\n]+)\|([^\]\n]+)\]\]/g, '$2')
    .replace(/\[\[([^\]\n]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\[![A-Za-z]+\][+-]?[ \t]*/gm, '')
    .replace(/==(?!\s)([^=\n]*[^=\s])==/g, '$1')
    .replace(/(\*\*|~~|\*|`)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function computeMarkdownStats(markdown: string): MarkdownStats {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let tasksTotal = 0
  let tasksDone = 0
  let inFence = false
  for (const l of lines) {
    const tr = l.trim()
    if (tr.startsWith('```')) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const m = /^[-*+]\s+\[(x|X| )\]\s+/.exec(tr)
    if (m) {
      tasksTotal += 1
      if (m[1].toLowerCase() === 'x') tasksDone += 1
    }
  }

  const plain = stripMarkdownToPlainText(markdown)
  const cjkMatches = plain.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) ?? []
  const cjkChars = cjkMatches.length
  const nonCjk = plain.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ')
  const latinWords = nonCjk.match(/[a-zA-Z0-9_'-]+/g)?.length ?? 0
  const totalUnits = cjkChars + latinWords
  const readingMinutes = totalUnits === 0 ? 0 : Math.max(1, Math.ceil(cjkChars / 350 + latinWords / 220))

  return {
    words: latinWords,
    cjkChars,
    totalUnits,
    readingMinutes,
    tasksTotal,
    tasksDone,
  }
}

export function extractTocHeadings(markdown: string): Array<{ id: string; level: number; title: string }> {
  const blocks = parseMarkdownBlocks(markdown, 0)
  const out: Array<{ id: string; level: number; title: string }> = []
  for (const b of blocks) {
    if (b.type === 'heading') {
      out.push({ id: slugifyHeading(b.text, out.length), level: b.level, title: b.text })
    }
  }
  return out
}
