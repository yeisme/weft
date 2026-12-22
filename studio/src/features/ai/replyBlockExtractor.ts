import { mapSources } from '../../components/markdown/uiSource'
import { readUiSpecs } from '../../components/markdown/uiDocument'

export interface ExtractedCodeBlock {
  lang: string
  code: string
  raw: string
}

export function extractFencedBlocks(markdown: string): ExtractedCodeBlock[] {
  const blocks: ExtractedCodeBlock[] = []
  mapSources(markdown, (source, raw) => {
    if (!source.inline && !source.unclosed && source.code.trim()) {
      blocks.push({ lang: source.lang || 'text', code: source.code.trim(), raw })
    }
    return raw
  })
  return blocks
}

/** Exclude both markup forms from titles and summaries, even when a reply was interrupted. */
export function stripFencedBlocks(markdown: string): string {
  return mapSources(markdown, () => '', part =>
    part.split(/\r?\n/).filter(line => !/^\s*(?:`{3,}|~{3,})/.test(line)).join('\n')).trim()
}

/** Valid cards own their source controls. Ordinary code and malformed blocks remain extractable. */
export function replyBlockActions(markdown: string) {
  const extractedBlocks: ExtractedCodeBlock[] = []
  let comparisonOnly = false
  mapSources(markdown, (source, raw) => {
    const specs = readUiSpecs(source)
    if (!specs.length && source.code.trim()) {
      extractedBlocks.push({ lang: source.lang || 'text', code: source.code.trim(), raw })
    }
    if (raw.trim() === markdown.trim()) comparisonOnly = specs.length === 1 && specs[0].kind === 'asset-compare'
    return raw
  })
  return { extractedBlocks, comparisonOnly }
}
