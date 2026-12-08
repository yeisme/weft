// Lossless source-preserving block splitter for Obsidian-style Live Preview editing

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
    /^(#{1,4}\s|```|>\s?|[-*+]\s|\d+\.\s|-{3,}$|\*{3,}$|:::(?:note|tip|warn|warning)\b|<details(?:\s+open)?\s*>)/i.test(
      trimmed,
    ) ||
    STANDALONE_ASSET_RE.test(trimmed) ||
    STANDALONE_READABLE_ASSET_RE.test(trimmed)
  )
}

function findLeadingFrontmatterEnd(lines: string[]): number {
  if (lines.length < 3 || lines[0].trim() !== '---') return -1
  let hasEntry = false
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (trimmed === '---') return hasEntry ? i : -1
    if (!trimmed || trimmed.startsWith('#')) continue
    if (!/^([a-zA-Z0-9_.\u4e00-\u9fff-]+)\s*:\s*(.*)$/.test(trimmed)) return -1
    hasEntry = true
  }
  return -1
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

    // Fenced code block
    if (/^```([a-zA-Z0-9_-]*)\s*$/.test(trimmed)) {
      i += 1
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) i += 1
      const end = i < lines.length ? i : lines.length - 1
      pushBlock(start, end)
      i = end + 1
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

    // Standalone asset card, heading, or horizontal rule
    if (
      STANDALONE_READABLE_ASSET_RE.test(trimmed) ||
      STANDALONE_ASSET_RE.test(trimmed) ||
      /^(#{1,4})\s+/.test(trimmed) ||
      /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)
    ) {
      pushBlock(start, start)
      i = start + 1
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
    while (i < lines.length && lines[i].trim() && !isBlockStarter(lines[i].trim())) {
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
