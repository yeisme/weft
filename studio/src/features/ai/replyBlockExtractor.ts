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
