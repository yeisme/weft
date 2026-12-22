import { isMdxUiRootLine, MDX_UI_ROOT_TAGS } from './mdxGenerativeUi'

export type UiLanguage = 'mdx' | 'mdx-ui' | 'intelligent-ui' | 'weft-ui'

export function isUiLanguage(language: string): language is UiLanguage {
  return ['mdx-ui', 'mdx', 'intelligent-ui', 'weft-ui'].includes(language)
}

export interface SourceRange {
  start: number
  end: number
  lang: string
  code: string
  unclosed: boolean
  inline: boolean
}

/** Find the end of the outer element, respecting child tags, quoted '>' and JSON attributes. */
function scanRoot(lines: string[], start: number): number {
  const names: string[] = []
  let quote = '', tag = '', braces = 0, closing = false, last = ''
  let comment = false
  for (let row = start; row < lines.length; row++) {
    const line = lines[row]
    for (let pos = 0; pos < line.length; pos++) {
      const ch = line[pos]
      if (comment) {
        if (line.startsWith('-->', pos)) { comment = false; pos += 2 }
      } else if (!tag) {
        if (ch !== '<') continue
        if (line.startsWith('<!--', pos)) { comment = true; pos += 3; continue }
        const name = /^<(\/?)([A-Z][\w-]*)/.exec(line.slice(pos))
        if (!name) continue
        tag = name[2]
        closing = Boolean(name[1])
        pos += name[0].length - 1
        last = ''
      } else if (quote) {
        if (ch === '\\') pos++
        else if (ch === quote) quote = ''
      } else if (ch === '"' || ch === "'" || ch === '`') quote = ch
      else if (ch === '{') braces++
      else if (ch === '}' && braces) braces--
      else if (!braces && ch === '>') {
        if (closing) {
          const at = names.lastIndexOf(tag)
          if (at >= 0) names.length = at
        } else if (last !== '/') names.push(tag)
        tag = ''
        if (!names.length && !isMdxUiRootLine(line.slice(pos + 1).trimStart())) return row
      } else if (!/\s/.test(ch)) last = ch
    }
  }
  return -1
}

/** One splitter for reading, Live editing, reply cleanup, snapshots and the offline viewer.
 * Also skips ordinary code so literal JSX examples always stay literal. */
export function sourceAt(lines: string[], start: number): SourceRange | undefined {
  const line = lines[start].trim()
  // Keep examples literal even when the outer code fence includes a file name or language options.
  const fence = /^(`{3,}|~{3,})[ \t]*([^\s`~]*)(?:[ \t]+[^`]*)?$/.exec(line)
  if (fence) {
    let row = start + 1
    while (row < lines.length) {
      const tail = lines[row].trim()
      if (tail.startsWith(fence[1]) && /^(`+|~+)$/.test(tail)) break
      row++
    }
    const unclosed = row === lines.length
    return { start, end: unclosed ? row - 1 : row, lang: fence[2].toLowerCase(),
      code: lines.slice(start + 1, row).join('\n'), unclosed, inline: false }
  }
  if (!isMdxUiRootLine(line)) return
  const until = scanRoot(lines, start)
  const end = until === -1 ? lines.length - 1 : until
  return { start, end, lang: 'mdx-ui', code: lines.slice(start, end + 1).join('\n'), unclosed: until === -1, inline: true }
}

export function mapSources(
  markdown: string,
  replace: (source: SourceRange, raw: string) => string,
  prose: (part: string) => string = part => part,
): string {
  const lines = markdown.split('\n')
  const out: string[] = []
  let first = 0
  for (let row = 0; row < lines.length; row++) {
    const source = sourceAt(lines, row)
    if (!source) continue
    if (first < row) out.push(prose(lines.slice(first, row).join('\n')))
    const raw = lines.slice(row, source.end + 1).join('\n')
    const next = replace(source, raw)
    if (next) out.push(next)
    first = source.end + 1
    row = source.end
  }
  if (first < lines.length) out.push(prose(lines.slice(first).join('\n')))
  return out.join('\n')
}

/** During transport a component name or fence language can itself be split across chunks.
 * Defer just that final line. A normal code block keeps its literal partial text. */
export function deferUiPrefix(markdown: string) {
  const start = markdown.lastIndexOf('\n') + 1
  const tail = markdown.slice(start).trim()
  const opening = /^(?:`{3,}|~{3,})\s*([\w-]*)$/.exec(tail)
  const candidate = opening
    ? ['weft-ui', 'mdx-ui', 'intelligent-ui'].some(lang => lang.startsWith(opening[1].toLowerCase()))
    : tail.startsWith('<') && MDX_UI_ROOT_TAGS.some(tag => ('<' + tag).startsWith(tail))
  if (!candidate) return markdown
  const lines = markdown.split('\n')
  for (let i = 0; i < lines.length - 1; i++) {
    const range = sourceAt(lines, i)
    if (range) {
      if (range.end >= lines.length - 1) return markdown
      i = range.end
    }
  }
  return markdown.slice(0, start)
}
