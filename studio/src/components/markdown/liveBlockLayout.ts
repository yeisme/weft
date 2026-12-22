import type { SourceBlock } from './liveMarkdownBlocks'
import { extractTocHeadings } from './markdownBlocks'
import { isMdxUiRootLine } from './mdxGenerativeUi'
import type { TocHeading } from './MarkdownTocBlock'

/**
 * Shared block-kind classification and gutter/rhythm alignment helpers for `LiveMarkdownEditor`.
 * Keeps rendered blocks, active rich blocks and gutter handles locked to the same first-line baseline.
 */
export type LiveBlockVisualKind =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'code'
  | 'callout'
  | 'quote'
  | 'table'
  | 'asset'
  | 'checklist'
  | 'details'
  | 'hr'
  | 'list'
  | 'paragraph'

const STANDALONE_ASSET_RE =
  /^(?:@\[[^\]]+\]\()?weft:\/\/asset\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\)?$/

export function classifyLiveBlock(raw: string): LiveBlockVisualKind {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const first = (lines[0] ?? '').trim()
  if (!first) return 'paragraph'
  if (/^#\s+/.test(first)) return 'h1'
  if (/^##\s+/.test(first)) return 'h2'
  if (/^###\s+/.test(first)) return 'h3'
  if (/^####\s+/.test(first)) return 'h4'
  if (/^```/.test(first) || /^\$\$/.test(first) || isMdxUiRootLine(first)) return 'code'
  if (/^:::(?:note|tip|warn|warning)\b/i.test(first)) return 'callout'
  if (/^<details(?:\s+open)?\s*>/i.test(first)) return 'details'
  if (first.startsWith('>')) {
    return /^>\s*\[![A-Za-z]+\]/.test(first) ? 'callout' : 'quote'
  }
  if (STANDALONE_ASSET_RE.test(first)) return 'asset'
  if (/^(-{3,}|\*{3,}|_{3,})$/.test(first)) return 'hr'
  if (first.includes('|') && lines.length > 1 && /^\|?\s*:?-{2,}:?/.test((lines[1] ?? '').trim())) {
    return 'table'
  }
  if (/^[-*+]\s+\[(?:x|X| )\](?:\s|$)/.test(first)) return 'checklist'
  if (/^(?:[-*+]\s+|\d+\.\s+)/.test(first)) return 'list'
  return 'paragraph'
}

export function isCardStyleBlock(kind: LiveBlockVisualKind): boolean {
  return (
    kind === 'code' ||
    kind === 'callout' ||
    kind === 'quote' ||
    kind === 'table' ||
    kind === 'asset' ||
    kind === 'checklist' ||
    kind === 'details'
  )
}

/** Outer row rhythm applied ABOVE the entire flex row (gutter + content move together). */
export function blockRowSpacingClass(kind: LiveBlockVisualKind, isFirstVisible: boolean): string {
  if (kind === 'h1') return isFirstVisible ? 'mt-0 mb-1' : 'mt-5 mb-1'
  if (kind === 'h2') return isFirstVisible ? 'mt-0 mb-1' : 'mt-4 mb-0.5'
  if (kind === 'h3' || kind === 'h4') return isFirstVisible ? 'mt-0 mb-0.5' : 'mt-3 mb-0.5'
  if (isCardStyleBlock(kind)) return isFirstVisible ? 'mt-0 mb-2' : 'my-1.5'
  return 'my-0.5'
}

/** Top padding for the 20px `+ ⋮⋮` gutter column so handles lock to each block's first-line baseline. */
export function gutterTopOffsetClass(kind: LiveBlockVisualKind): string {
  if (kind === 'h1') return 'pt-[7px]'
  if (kind === 'h2') return 'pt-[4px]'
  if (kind === 'h3' || kind === 'h4') return 'pt-[3px]'
  if (isCardStyleBlock(kind)) return 'pt-[11px]'
  if (kind === 'hr') return 'pt-[6px]'
  return 'pt-[4px]'
}

/** Matches whole-document TOC headings to each block's 0-based `startLine`. */
export function resolveLiveDocHeadings(value: string, blocks: readonly SourceBlock[]): TocHeading[] {
  const headings = extractTocHeadings(value)
  if (headings.length === 0) return headings
  let cursor = 0
  return headings.map((h) => {
    const matchIdx = blocks.findIndex((b, idx) => {
      if (idx < cursor) return false
      const m = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(b.raw.trim())
      return Boolean(m && m[1].length === h.level && m[2].trim() === h.title)
    })
    if (matchIdx !== -1) {
      cursor = matchIdx + 1
      return { ...h, lineIndex: blocks[matchIdx]!.startLine }
    }
    return h
  })
}
