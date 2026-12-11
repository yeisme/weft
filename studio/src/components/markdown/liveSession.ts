// Session model of the Live editor: ONE block (or one new block) is being edited at a time, on
// either the rich WYSIWYG surface or the Markdown source textarea. Pure helpers, no React.
import {
  appendSourceBlock,
  insertSourceBlockAfter,
  replaceSourceBlock,
  type SourceBlock,
} from './liveMarkdownBlocks'
import { isRichDraft } from './richBlockModel'

export type SessionCaret = 'start' | 'end' | { start: number; end: number }
export type SessionSurface = 'rich' | 'source'

export interface EditingSession {
  /** `block` edits block `anchor`; `new` inserts below block `anchor` (null appends at the end). */
  kind: 'block' | 'new'
  anchor: number | null
  baseDoc: string
  draft: string
  syncedValue: string
  surface: SessionSurface
  /** Where the caret lands when the surface mounts (Markdown offsets into the draft). */
  caret: SessionCaret
  /** Open the Nth link's editor right away (⌘+Click on a link in the rendered block). */
  linkIndex?: number
  /** Bumped whenever the surface must remount so focus + caret apply again. */
  nonce: number
}

/** Rich surface for paragraphs / headings / quotes / lists; everything else edits as Markdown source. */
export const surfaceFor = (draft: string): SessionSurface => (isRichDraft(draft) ? 'rich' : 'source')

/** The document that results from editing `draft` inside `session`. */
export function sessionDoc(session: EditingSession, blocks: SourceBlock[], draft: string): string {
  const { kind, anchor, baseDoc } = session
  if (kind === 'block') return replaceSourceBlock(baseDoc, blocks[anchor ?? 0], draft)
  return anchor === null ? appendSourceBlock(baseDoc, draft) : insertSourceBlockAfter(baseDoc, anchor, draft)
}

/** Index the session's block has (or will have) in `baseDoc`'s block list. */
export function sessionIndex(session: EditingSession, blockCount: number): number {
  if (session.kind === 'block') return session.anchor ?? 0
  return session.anchor === null ? blockCount : session.anchor + 1
}

interface CaretHit {
  node: Node
  offset: number
}

function caretHitAt(x: number, y: number): CaretHit | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  const pos = doc.caretPositionFromPoint?.(x, y)
  if (pos) return { node: pos.offsetNode, offset: pos.offset }
  const range = doc.caretRangeFromPoint?.(x, y)
  return range ? { node: range.startContainer, offset: range.startOffset } : null
}

/**
 * Where in `raw` a click on the rendered block landed, so the editor opens with the caret under
 * the pointer instead of at the end. The rendered text node is located in the Markdown by value
 * (the n-th identical node ↔ the n-th occurrence); chips, markup or anything ambiguous → `undefined`.
 */
export function caretFromClick(block: HTMLElement, x: number, y: number, raw: string): SessionCaret | undefined {
  const hit = caretHitAt(x, y)
  if (!hit || hit.node.nodeType !== 3 || !block.contains(hit.node)) return undefined
  const data = hit.node.nodeValue ?? ''
  if (!data.trim()) return undefined
  let nth = 0
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n && n !== hit.node; n = walker.nextNode()) if (n.nodeValue === data) nth += 1
  let at = -1
  for (let i = 0; i <= nth; i += 1) {
    at = raw.indexOf(data, at + 1)
    if (at === -1) return undefined
  }
  const offset = at + hit.offset
  return { start: offset, end: offset }
}

const INTERACTIVE = 'a,button,input,select,textarea,summary,label,[role="button"],[data-md-interactive]'

/** True when `target` is (inside) something with its own click behaviour — a link, chip, checkbox, toggle … */
export function hitsInteractive(target: EventTarget | null, wrapper: HTMLElement): boolean {
  const hit = (target as Element | null)?.closest?.(INTERACTIVE)
  return Boolean(hit && hit !== wrapper && wrapper.contains(hit))
}
