import { findFrontmatterEnd } from './yamlFrontmatter'

export type MarkdownTokenKind =
  | 'plain'
  | 'fm-fence'
  | 'fm-key'
  | 'fm-val'
  | 'comment'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'fence'
  | 'code'
  | 'math'
  | 'ref'
  | 'link'
  | 'quote'
  | 'task-done'
  | 'task-todo'
  | 'bullet'
  | 'bold'
  | 'emph'
  | 'toc'

export interface HighlightSpan {
  text: string
  kind: MarkdownTokenKind
}

const INLINE_PATTERN =
  /(@\[[^\]\n]+\]\(weft:\/\/[^\s)]+\)|\[\[[^\]\n]+\]\]|\[\^[a-zA-Z0-9_-]+\]|\[[^\]\n]+\]\([^\s)]+\)|`[^`\n]+`|\$\$[^$\n]+\$\$|\$[^$\s][^$\n]*?\$|\*\*[^*\n]+\*\*|==[^=\n]+==|~~[^~\n]+~~|\*[^*\n]+\*|(?:^|\s)#[a-zA-Z0-9_\-\u4e00-\u9fff/]+|https?:\/\/[^\s)<>]+)/gu

function tokenizeInline(line: string, baseKind: MarkdownTokenKind = 'plain'): HighlightSpan[] {
  if (!line) return []
  const spans: HighlightSpan[] = []
  let last = 0
  INLINE_PATTERN.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = INLINE_PATTERN.exec(line)) !== null) {
    let start = m.index
    let raw = m[0]
    // Preserve leading whitespace before #tag so only the tag is tinted.
    if (/^\s#/.test(raw)) {
      start += 1
      raw = raw.slice(1)
    }
    if (start > last) {
      spans.push({ text: line.slice(last, start), kind: baseKind })
    }
    let kind: MarkdownTokenKind = baseKind
    if (raw.startsWith('@[') || raw.startsWith('[[') || raw.startsWith('[^') || raw.startsWith('#')) {
      kind = 'ref'
    } else if (raw.startsWith('[') || raw.startsWith('http')) {
      kind = 'link'
    } else if (raw.startsWith('`')) {
      kind = 'code'
    } else if (raw.startsWith('$')) {
      kind = 'math'
    } else if (raw.startsWith('**')) {
      kind = 'bold'
    } else if (raw.startsWith('*') || raw.startsWith('~~') || raw.startsWith('==')) {
      kind = 'emph'
    }
    spans.push({ text: raw, kind })
    last = start + raw.length
  }
  if (last < line.length) {
    spans.push({ text: line.slice(last), kind: baseKind })
  }
  return spans
}

/**
 * Pure line-by-line Markdown + YAML frontmatter + Weft syntax tokenizer.
 * Produces spans whose concatenated `.text` equals `source` byte-for-byte, guaranteeing exact
 * character parity between the syntax-highlighted `<pre>` backdrop and the transparent `<textarea>`.
 */
export function tokenizeMarkdownSource(source: string): HighlightSpan[][] {
  const lines = source.split('\n')
  const normalizedLines = lines.map((l) => l.replace(/\r$/, ''))
  const fmEnd = findFrontmatterEnd(normalizedLines)
  const out: HighlightSpan[][] = []

  let inFence = false
  let fenceLang = ''
  let inMath = false

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!
    const line = rawLine.replace(/\r$/, '')
    const cr = rawLine.length > line.length ? '\r' : ''
    const pushLine = (spans: HighlightSpan[]) => {
      if (cr) spans.push({ text: cr, kind: 'plain' })
      out.push(spans)
    }

    // 1. Leading YAML frontmatter
    if (fmEnd !== -1 && i <= fmEnd) {
      if (i === 0 || i === fmEnd) {
        pushLine([{ text: line, kind: 'fm-fence' }])
      } else if (/^\s*#/.test(line)) {
        pushLine([{ text: line, kind: 'comment' }])
      } else {
        const kv = /^(\s*[a-zA-Z0-9_-]+\s*:)(.*)$/.exec(line)
        if (kv) {
          pushLine([
            { text: kv[1]!, kind: 'fm-key' },
            ...(kv[2] ? [{ text: kv[2], kind: 'fm-val' as const }] : []),
          ])
        } else if (/^\s*-\s+/.test(line)) {
          const itemMatch = /^(\s*-\s+)(.*)$/.exec(line)!
          pushLine([
            { text: itemMatch[1]!, kind: 'bullet' },
            ...(itemMatch[2] ? [{ text: itemMatch[2], kind: 'fm-val' as const }] : []),
          ])
        } else {
          pushLine([{ text: line, kind: 'fm-val' }])
        }
      }
      continue
    }

    const trimmed = line.trim()

    // 2. Display math blocks $$ ... $$
    if (!inFence && /^\$\$/.test(trimmed)) {
      if (!inMath && trimmed.length > 2 && trimmed.endsWith('$$')) {
        pushLine([{ text: line, kind: 'math' }])
        continue
      }
      inMath = !inMath
      pushLine([{ text: line, kind: 'math' }])
      continue
    }
    if (inMath) {
      pushLine([{ text: line, kind: 'math' }])
      continue
    }

    // 3. Fenced code / svg / weft-ui / html-preview blocks
    const fenceOpen = /^(\s*```+)([a-zA-Z0-9_-]*\s*)$/.exec(line)
    if (fenceOpen) {
      if (!inFence) {
        inFence = true
        fenceLang = fenceOpen[2]!.trim().toLowerCase()
        pushLine([
          { text: fenceOpen[1]!, kind: 'fm-fence' },
          ...(fenceOpen[2] ? [{ text: fenceOpen[2], kind: 'fence' as const }] : []),
        ])
      } else if (!fenceOpen[2]!.trim()) {
        inFence = false
        fenceLang = ''
        pushLine([{ text: line, kind: 'fm-fence' }])
      } else {
        pushLine([{ text: line, kind: 'code' }])
      }
      continue
    }
    if (inFence) {
      if (/^\s*(?:\/\/|#)/.test(line) && fenceLang !== 'html' && fenceLang !== 'svg') {
        pushLine([{ text: line, kind: 'comment' }])
      } else {
        pushLine([{ text: line, kind: 'code' }])
      }
      continue
    }

    // 4. Headings (# .. ####)
    const heading = /^(\s*#{1,6})(\s+.*)$/.exec(line)
    if (heading) {
      const level = heading[1]!.trim().length
      const kind: MarkdownTokenKind = level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3'
      pushLine([
        { text: heading[1]!, kind: 'ref' },
        { text: heading[2]!, kind },
      ])
      continue
    }

    // 5. [TOC] & Horizontal Rule & Callout fences
    if (/^\[(?:\[toc\]|toc)\]$/i.test(trimmed) || /^:::(?:note|tip|warn|warning)?\b/i.test(trimmed)) {
      pushLine([{ text: line, kind: 'toc' }])
      continue
    }
    if (/^(?:---|\*\*\*|___)\s*$/.test(trimmed)) {
      pushLine([{ text: line, kind: 'fm-fence' }])
      continue
    }

    // 6. Blockquote & Obsidian [!alert]
    const quote = /^(\s*>+\s*)(.*)$/.exec(line)
    if (quote) {
      const alertMatch = /^(\[![a-zA-Z]+\][+-]?)(\s*.*)$/.exec(quote[2]!)
      if (alertMatch) {
        pushLine([
          { text: quote[1]!, kind: 'quote' },
          { text: alertMatch[1]!, kind: 'toc' },
          ...tokenizeInline(alertMatch[2]!, 'quote'),
        ])
      } else {
        pushLine([
          { text: quote[1]!, kind: 'quote' },
          ...tokenizeInline(quote[2]!, 'quote'),
        ])
      }
      continue
    }

    // 7. Task checklists (- [x] / - [ ]) and list bullets
    const task = /^(\s*[-*+]\s+\[)([ xX])(\])(.*)$/.exec(line)
    if (task) {
      const checked = task[2] !== ' '
      pushLine([
        { text: task[1]!, kind: 'bullet' },
        { text: task[2]!, kind: checked ? 'task-done' : 'task-todo' },
        { text: task[3]!, kind: 'bullet' },
        ...tokenizeInline(task[4]!, checked ? 'emph' : 'plain'),
      ])
      continue
    }

    const bullet = /^(\s*(?:[-*+]|\d+\.)\s+)(.*)$/.exec(line)
    if (bullet) {
      pushLine([
        { text: bullet[1]!, kind: 'bullet' },
        ...tokenizeInline(bullet[2]!),
      ])
      continue
    }

    // 7b. Footnote definition (`[^id]: body`)
    const footnoteDef = /^(\s*\[\^[a-zA-Z0-9_-]+\]:)(.*)$/.exec(line)
    if (footnoteDef) {
      pushLine([
        { text: footnoteDef[1]!, kind: 'ref' },
        ...tokenizeInline(footnoteDef[2]!),
      ])
      continue
    }

    // 8. Standard paragraph / table / inline math / tags / weft refs
    pushLine(tokenizeInline(line))
  }

  return out
}
