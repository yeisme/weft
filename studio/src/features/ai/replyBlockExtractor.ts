import { parseWeftUi, specHasContent } from '../../components/markdown/generativeUiSpec'

export interface ExtractedCodeBlock {
  lang: string
  code: string
  raw: string
}

const FENCE_RE = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g

/**
 * Extracts fenced code / svg / weft-ui blocks from an assistant markdown reply.
 */
export function extractFencedBlocks(markdown: string): ExtractedCodeBlock[] {
  if (!markdown) return []
  const out: ExtractedCodeBlock[] = []
  let match: RegExpExecArray | null
  FENCE_RE.lastIndex = 0
  while ((match = FENCE_RE.exec(markdown)) !== null) {
    const lang = (match[1] || 'text').trim().toLowerCase()
    const code = (match[2] || '').trim()
    if (code.length > 0) {
      out.push({ lang, code, raw: match[0] })
    }
  }
  return out
}

/**
 * The reply with every fenced block removed, markers included, so what is left is prose that can
 * become a title or a summary. A block that is never closed (a reply that is still streaming)
 * swallows the rest of the text, as it does when rendered. Mirrors `stripFencedBlocks` in
 * `internal/prototype`, which applies the same rule on the daemon.
 */
export function stripFencedBlocks(markdown: string): string {
  if (!markdown.includes('```') && !markdown.includes('~~~')) return markdown.trim()
  const kept: string[] = []
  let open: { ch: string; n: number } | null = null
  for (const line of markdown.split(/\r?\n/)) {
    const t = line.trim()
    const run = /^(?:`{3,}|~{3,})/.exec(t)?.[0]
    if (open) {
      if (run && run[0] === open.ch && run.length >= open.n && run.length === t.length) open = null
      continue
    }
    if (!run) {
      kept.push(line)
      continue
    }
    // "```x```" is inline code rather than a fence, but a line that starts that way stays out of
    // the prose all the same.
    if (run[0] !== '`' || !t.slice(run.length).includes('`')) open = { ch: run[0], n: run.length }
  }
  return kept.join('\n').trim()
}

/** Keep malformed and empty card sources available for repair and copy. */
export function replyBlockActions(markdown: string) {
  const blocks = extractFencedBlocks(markdown)
  const extractedBlocks: ExtractedCodeBlock[] = []
  let comparisonOnly = false
  for (const block of blocks) {
    const parsed = block.lang === 'weft-ui' && parseWeftUi(block.code)
    if (!parsed || !parsed.ok || !parsed.specs.some(specHasContent)) {
      extractedBlocks.push(block)
    } else if (blocks.length === 1 && block.raw === markdown.trim()) {
      comparisonOnly = parsed.specs.length === 1 && parsed.specs[0].kind === 'asset-compare'
    }
  }
  return { extractedBlocks, comparisonOnly }
}
