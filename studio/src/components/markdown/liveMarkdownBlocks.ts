// Lossless source-preserving block splitter for Obsidian-style Live Preview editing
import { useUndoStore, type UndoEntry } from '../../state/undoStore'
import { matchDisplayMath, startsDisplayMath } from './mathSyntax'
import { isMdxUiRootLine } from './mdxGenerativeUi'
import { sourceAt } from './uiSource'
import { findFrontmatterEnd } from './yamlFrontmatter'

export interface SourceBlock {
  index: number
  startLine: number
  endLine: number
  raw: string
}

const STANDALONE_ASSET_RE = /^weft:\/\/asset\/([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)$/
const STANDALONE_READABLE_ASSET_RE =
  /^@\[([^\]]+)\]\(weft:\/\/asset\/([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)\)$/
const CALLOUT_START_RE = /^:::(note|tip|warn|warning)(?:\s+(.*))?$/i
const DETAILS_OPEN_RE = /^<details(?:\s+open)?\s*>$/i
const TOC_MARKER_RE = /^\[(?:\[toc\]|toc)\]$/i
const FOOTNOTE_DEF_RE = /^\[\^([a-zA-Z0-9_-]+)\]:(?:\s*(.*))$/

function isTableSeparator(line: string): boolean {
  const cells = line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

function isBlockStarter(trimmed: string): boolean {
  return (
    /^(#{1,4}\s|```|~~~|>\s?|[-*+]\s|\d+\.\s|-{3,}$|\*{3,}$|:::(?:note|tip|warn|warning)\b|<details(?:\s+open)?\s*>)/i.test(
      trimmed,
    ) ||
    isMdxUiRootLine(trimmed) ||
    TOC_MARKER_RE.test(trimmed) ||
    FOOTNOTE_DEF_RE.test(trimmed) ||
    STANDALONE_ASSET_RE.test(trimmed) ||
    STANDALONE_READABLE_ASSET_RE.test(trimmed)
  )
}

/** Closing-fence index of the leading YAML block (shared detector, see `yamlFrontmatter.ts`), or -1. */
function findLeadingFrontmatterEnd(lines: string[]): number {
  return findFrontmatterEnd(lines)
}

export function splitMarkdownIntoSourceBlocks(markdown: string): SourceBlock[] {
  if (!markdown.trim()) return []
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: SourceBlock[] = []
  let i = 0

  const pushBlock = (startLine: number, endLine: number) => {
    blocks.push({
      index: blocks.length,
      startLine,
      endLine,
      raw: lines.slice(startLine, endLine + 1).join('\n'),
    })
  }

  const fmEnd = findLeadingFrontmatterEnd(lines)
  if (fmEnd !== -1) {
    pushBlock(0, fmEnd)
    i = fmEnd + 1
  }

  while (i < lines.length) {
    const trimmed = lines[i].trim()
    if (!trimmed) {
      i += 1
      continue
    }

    const start = i

    const source = sourceAt(lines, i)
    if (source) {
      pushBlock(start, source.end)
      i = source.end + 1
      continue
    }

    // Display math (`$$ x $$` or a `$$`-fenced block) is ONE block, edited as Markdown source
    const math = matchDisplayMath(lines, i)
    if (math) {
      pushBlock(start, math.end)
      i = math.end + 1
      continue
    }

    // Callout block
    if (CALLOUT_START_RE.test(trimmed)) {
      i += 1
      while (i < lines.length && lines[i].trim() !== ':::') i += 1
      const end = i < lines.length ? i : lines.length - 1
      pushBlock(start, end)
      i = end + 1
      continue
    }

    // Collapsible <details> block
    if (
      DETAILS_OPEN_RE.test(trimmed) ||
      /^<details(?:\s+open)?\s*>.*<\/details>\s*$/i.test(trimmed)
    ) {
      if (/<\/details>\s*$/i.test(trimmed)) {
        pushBlock(start, start)
        i = start + 1
      } else {
        i += 1
        while (i < lines.length && !/<\/details>\s*$/i.test(lines[i].trim())) i += 1
        const end = i < lines.length ? i : lines.length - 1
        pushBlock(start, end)
        i = end + 1
      }
      continue
    }

    // Standalone asset card, [TOC], heading, or horizontal rule
    if (
      STANDALONE_READABLE_ASSET_RE.test(trimmed) ||
      STANDALONE_ASSET_RE.test(trimmed) ||
      isMdxUiRootLine(trimmed) ||
    TOC_MARKER_RE.test(trimmed) ||
      /^(#{1,4})\s+/.test(trimmed) ||
      /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)
    ) {
      pushBlock(start, start)
      i = start + 1
      continue
    }

    // Consecutive footnote definitions (`[^id]: ...`)
    if (FOOTNOTE_DEF_RE.test(trimmed)) {
      while (i < lines.length) {
        if (!FOOTNOTE_DEF_RE.test(lines[i].trim())) break
        i += 1
        while (i < lines.length && /^(?: {2,}|\t)\S/.test(lines[i])) i += 1
        if (i + 1 < lines.length && !lines[i].trim() && FOOTNOTE_DEF_RE.test(lines[i + 1].trim())) {
          i += 1
        }
      }
      pushBlock(start, i - 1)
      continue
    }

    // GFM Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      i += 2
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) i += 1
      pushBlock(start, i - 1)
      continue
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      while (i < lines.length && lines[i].trim().startsWith('>')) i += 1
      pushBlock(start, i - 1)
      continue
    }

    // Unordered / checklist
    if (/^[-*+]\s+/.test(trimmed)) {
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) i += 1
      pushBlock(start, i - 1)
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) i += 1
      pushBlock(start, i - 1)
      continue
    }

    // Paragraph
    i += 1
    while (i < lines.length && lines[i].trim() && !isBlockStarter(lines[i].trim()) && !startsDisplayMath(lines, i)) {
      i += 1
    }
    pushBlock(start, i - 1)
  }

  return blocks
}

export function replaceSourceBlock(
  markdown: string,
  block: SourceBlock,
  nextRaw: string,
): string {
  const hasCRLF = markdown.includes('\r\n')
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const before = lines.slice(0, block.startLine)
  const after = lines.slice(block.endLine + 1)

  let combined: string[]
  if (nextRaw.trim() === '') {
    // Collapse redundant blank separator when a block is deleted
    const cleanAfter =
      before.length > 0 && after.length > 0 && after[0].trim() === '' ? after.slice(1) : after
    combined = [...before, ...cleanAfter]
  } else {
    combined = [...before, ...nextRaw.replace(/\r\n/g, '\n').split('\n'), ...after]
  }

  return combined.join(hasCRLF ? '\r\n' : '\n')
}

export function appendSourceBlock(markdown: string, draft: string): string {
  if (!draft.trim()) return markdown
  const cleanDraft = draft.replace(/\r\n/g, '\n')
  if (!markdown.trim()) return cleanDraft
  const trimmedEnd = markdown.replace(/\r\n/g, '\n').replace(/\s+$/, '')
  return `${trimmedEnd}\n\n${cleanDraft}`
}

// ---------------------------------------------------------------------------
// Notion-style block transforms. Every function is pure, returns the full next
// markdown string (or the input untouched when the request is a no-op), keeps
// CRLF line endings, and only rewrites the lines that belong to the operation.
// ---------------------------------------------------------------------------

export type SourceBlockKind =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'checklist'
  | 'quote'
  | 'callout'
  | 'code'

interface ParsedDoc {
  crlf: boolean
  lines: string[]
  blocks: SourceBlock[]
  /** Leading YAML frontmatter is always block 0 and must stay on top. */
  pinnedTop: boolean
}

function parseDoc(markdown: string): ParsedDoc {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  return {
    crlf: markdown.includes('\r\n'),
    lines,
    blocks: splitMarkdownIntoSourceBlocks(markdown),
    pinnedTop: findLeadingFrontmatterEnd(lines) !== -1,
  }
}

function joinDoc(lines: string[], crlf: boolean): string {
  return lines.join(crlf ? '\r\n' : '\n')
}

function isBlankLine(line: string): boolean {
  return line.trim() === ''
}

/** True when block `index` is the leading YAML frontmatter block. */
export function isFrontmatterSourceBlock(markdown: string, index: number): boolean {
  return index === 0 && parseDoc(markdown).pinnedTop
}

/**
 * Moves block `fromIndex` so that it ends up at position `toIndex` of the block order.
 * Untouched neighbours keep their original spacing; blocks that become newly adjacent are
 * separated by one blank line so they can never merge into a paragraph. Frontmatter is pinned.
 */
export function moveSourceBlock(markdown: string, fromIndex: number, toIndex: number): string {
  const { crlf, lines, blocks, pinnedTop } = parseDoc(markdown)
  const count = blocks.length
  if (fromIndex < 0 || fromIndex >= count || (pinnedTop && fromIndex === 0)) return markdown
  const target = Math.max(pinnedTop ? 1 : 0, Math.min(count - 1, toIndex))
  if (target === fromIndex) return markdown

  const order = blocks.map((_, i) => i)
  order.splice(fromIndex, 1)
  order.splice(target, 0, fromIndex)

  const out = lines.slice(0, blocks[0].startLine)
  order.forEach((bi, pos) => {
    if (pos > 0) {
      const prev = order[pos - 1]
      if (bi === prev + 1) out.push(...lines.slice(blocks[prev].endLine + 1, blocks[bi].startLine))
      else out.push('')
    }
    out.push(...lines.slice(blocks[bi].startLine, blocks[bi].endLine + 1))
  })
  out.push(...lines.slice(blocks[count - 1].endLine + 1))
  return joinDoc(out, crlf)
}

/** Inserts `raw` as a new block right after block `afterIndex` (-1 → before the first block). */
export function insertSourceBlockAfter(markdown: string, afterIndex: number, raw: string): string {
  const clean = raw.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '')
  if (!clean.trim()) return markdown
  const { crlf, lines, blocks, pinnedTop } = parseDoc(markdown)
  if (blocks.length === 0) return appendSourceBlock(markdown, clean)

  const idx = Math.max(pinnedTop ? 0 : -1, Math.min(blocks.length - 1, afterIndex))
  const rawLines = clean.split('\n')
  if (idx === -1) {
    const head = lines.slice(0, blocks[0].startLine)
    return joinDoc([...head, ...rawLines, '', ...lines.slice(blocks[0].startLine)], crlf)
  }
  const head = lines.slice(0, blocks[idx].endLine + 1)
  const tail = lines.slice(blocks[idx].endLine + 1)
  const needsGapAfter = tail.length > 0 && !isBlankLine(tail[0])
  return joinDoc([...head, '', ...rawLines, ...(needsGapAfter ? [''] : []), ...tail], crlf)
}

/** Inserts an identical copy of block `index` directly below it. */
export function duplicateSourceBlock(markdown: string, index: number): string {
  const { blocks, pinnedTop } = parseDoc(markdown)
  const block = blocks[index]
  if (!block || (pinnedTop && index === 0)) return markdown
  return insertSourceBlockAfter(markdown, index, block.raw)
}

/** Removes block `index` together with one adjacent blank separator. */
export function deleteSourceBlock(markdown: string, index: number): string {
  const { crlf, lines, blocks } = parseDoc(markdown)
  const block = blocks[index]
  if (!block) return markdown
  const before = lines.slice(0, block.startLine)
  let after = lines.slice(block.endLine + 1)
  if (before.every(isBlankLine)) {
    while (after.length > 0 && isBlankLine(after[0])) after = after.slice(1)
  } else if (after.length > 0 && isBlankLine(after[0])) {
    after = after.slice(1)
  }
  return joinDoc([...before, ...after], crlf)
}

const BLOCKQUOTE_MARKER_RE = /^\[![A-Za-z]+\][+-]?[ \t]*/
const LIST_MARKER_RE = /^(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/

/** Extracts the editable text lines of a block, stripping its structural markdown. */
function extractBlockLines(raw: string): { lines: string[]; code: boolean } {
  const all = raw.replace(/\r\n/g, '\n').split('\n')
  const first = all[0].trim()

  const fence = /^```[a-zA-Z0-9_-]*\s*$/.test(first)
  if (fence) {
    const inner = all.slice(1)
    if (inner.length > 0 && /^\s*```\s*$/.test(inner[inner.length - 1])) inner.pop()
    return { lines: inner, code: true }
  }

  if (/^:::(?:note|tip|warn|warning)\b/i.test(first)) {
    const title = first.replace(/^:::\w+\s*/, '')
    const body = all.slice(1).filter((l) => l.trim() !== ':::')
    return { lines: [...(title ? [title] : []), ...body].map((l) => l.trim()), code: false }
  }

  const quote = first.startsWith('>')
  const stripped = all.map((line) => {
    let text = line.trim()
    if (quote) text = text.replace(/^>\s?/, '')
    return text.replace(/^#{1,6}\s+/, '').replace(LIST_MARKER_RE, '')
  })
  if (quote && stripped.length > 0) stripped[0] = stripped[0].replace(BLOCKQUOTE_MARKER_RE, '')
  return { lines: stripped.map((l) => l.trim()), code: false }
}

/** Pure raw → raw conversion used by {@link convertSourceBlock}. Unchanged raw → no-op. */
export function convertSourceBlockRaw(raw: string, kind: SourceBlockKind): string {
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(raw.trim())) return raw
  const { lines, code } = extractBlockLines(raw)
  const text = lines.map((l) => l.trim()).filter(Boolean)
  if (text.length === 0) return raw
  switch (kind) {
    case 'paragraph':
      return text.join('\n')
    case 'h1':
      return `# ${text.join(' ')}`
    case 'h2':
      return `## ${text.join(' ')}`
    case 'h3':
      return `### ${text.join(' ')}`
    case 'bullet':
      return text.map((l) => `- ${l}`).join('\n')
    case 'checklist':
      return text.map((l) => `- [ ] ${l}`).join('\n')
    case 'quote':
      return text.map((l) => `> ${l}`).join('\n')
    case 'callout':
      return ['> [!note]', ...text.map((l) => `> ${l}`)].join('\n')
    case 'code':
      return ['```', ...(code ? lines : text), '```'].join('\n')
  }
}

/** Re-types block `index` (heading, checklist, quote, callout, code, paragraph). */
export function convertSourceBlock(
  markdown: string,
  index: number,
  kind: SourceBlockKind,
): string {
  const { blocks, pinnedTop } = parseDoc(markdown)
  const block = blocks[index]
  if (!block || (pinnedTop && index === 0)) return markdown
  const next = convertSourceBlockRaw(block.raw, kind)
  return next === block.raw ? markdown : replaceSourceBlock(markdown, block, next)
}

// ---------------------------------------------------------------------------
// Unified undo wiring. Every markdown edit registers a `scope: 'markdown'` entry whose
// coalesceKey starts with the owning document's key, so bursts of typing merge into one
// step and the owner can purge its entries when the document goes away.
// ---------------------------------------------------------------------------

export interface MarkdownUndoInput {
  label: string
  /** `<docKey>:<channel>` — consecutive edits on one channel within 1.5s coalesce. */
  coalesceKey: string
  prev: string
  next: string
  apply: (doc: string) => void
}

export function registerMarkdownUndo({ label, coalesceKey, prev, next, apply }: MarkdownUndoInput): void {
  if (prev === next) return
  useUndoStore.getState().push({
    label,
    scope: 'markdown',
    coalesceKey,
    undo: () => apply(prev),
    redo: () => apply(next),
  })
}

/** Drops every undo/redo entry owned by `docKey` (their targets no longer exist). */
export function purgeMarkdownUndo(docKey: string): void {
  const owned = (entry: UndoEntry) => entry.coalesceKey?.startsWith(`${docKey}:`) ?? false
  useUndoStore.setState((s) => ({
    past: s.past.filter((entry) => !owned(entry)),
    future: s.future.filter((entry) => !owned(entry)),
  }))
}

export interface FootnoteDefinitionItem {
  id: string
  text: string
}

/** Parses `[^id]: text` entries out of a footnote block (preserving continuation lines). */
export function parseFootnoteBlockItems(raw: string): FootnoteDefinitionItem[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const items: FootnoteDefinitionItem[] = []
  let i = 0
  while (i < lines.length) {
    const m = FOOTNOTE_DEF_RE.exec(lines[i].trim())
    if (!m) {
      i += 1
      continue
    }
    const id = m[1]
    const parts = [m[2].trim()]
    i += 1
    while (i < lines.length && /^(?: {2,}|\t)\S/.test(lines[i])) {
      parts.push(lines[i].trim())
      i += 1
    }
    items.push({ id, text: parts.filter(Boolean).join(' ') })
  }
  return items
}

/** Collects all `[^id]: text` definitions in a full document outside fenced code blocks. */
export function extractFootnoteDefinitions(markdown: string): Record<string, string> {
  if (!markdown) return {}
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const map: Record<string, string> = {}
  let inFence = false
  let i = 0
  while (i < lines.length) {
    const tr = lines[i].trim()
    if (/^```/.test(tr)) {
      inFence = !inFence
      i += 1
      continue
    }
    if (!inFence) {
      const m = FOOTNOTE_DEF_RE.exec(tr)
      if (m) {
        const id = m[1]
        const parts = [m[2].trim()]
        i += 1
        while (i < lines.length && /^(?: {2,}|\t)\S/.test(lines[i])) {
          parts.push(lines[i].trim())
          i += 1
        }
        const text = parts.filter(Boolean).join(' ')
        if (text) map[id] = text
        continue
      }
    }
    i += 1
  }
  return map
}

function serializeFootnoteBlockItems(items: FootnoteDefinitionItem[]): string {
  return items
    .map((item) => {
      const cleanId = item.id.trim().replace(/[^a-zA-Z0-9_-]/g, '') || '1'
      const cleanText = item.text.trim() || 'Note'
      return `[^${cleanId}]: ${cleanText}`
    })
    .join('\n')
}

export function updateFootnoteInBlock(
  raw: string,
  index: number,
  next: FootnoteDefinitionItem,
): string {
  const items = parseFootnoteBlockItems(raw)
  if (index < 0 || index >= items.length) return raw
  const updated = items.map((item, idx) => (idx === index ? next : item))
  return serializeFootnoteBlockItems(updated)
}

export function addFootnoteToBlock(raw: string, next: FootnoteDefinitionItem): string {
  const items = parseFootnoteBlockItems(raw)
  return serializeFootnoteBlockItems([...items, next])
}

export function deleteFootnoteFromBlock(raw: string, index: number): string {
  const items = parseFootnoteBlockItems(raw)
  if (index < 0 || index >= items.length) return raw
  const remaining = items.filter((_, idx) => idx !== index)
  return remaining.length === 0 ? '' : serializeFootnoteBlockItems(remaining)
}
