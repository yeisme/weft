import { useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import type { InlineMarkdownHandlers } from '../../components/markdown/WeftMarkdownInline'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import type { CanvasNodeActs } from './canvasActs'
import { useCanvasCopyT } from './canvasCopy'
import { NodeMark } from './CanvasFaces'
import { splitNoteMarkdownSegments } from './canvasJsonModel'
import { CanvasJsonPreview } from './CanvasJsonPreview'

type Field = 'title' | 'body'
const PRESSED = 'button, a, [role="button"], pre'

/** A piece of paper. What is written on it is read where it lies, and a click writes on: the words keep their place and size. */
export function CanvasNoteFace({ node, readOnly, writing, handlers, acts }: {
  node: CanvasNodeDTO
  readOnly: boolean
  /** Writing is asked for from outside, for a new note or by a key. */
  writing: boolean
  handlers: InlineMarkdownHandlers
  acts: CanvasNodeActs
}) {
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const key = `${node.id}:${node.updated_at}`
  const saved = { key, title: node.title, body: node.body_md ?? '' }
  const [draft, setDraft] = useState(saved)
  const now = draft.key === key ? draft : saved
  const [field, setField] = useState<Field | null>(null)
  const [mentioning, setMentioning] = useState(false)
  const line = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const down = useRef<{ x: number; y: number } | null>(null)
  const open = readOnly ? null : field ?? (writing ? 'body' : null)
  const segments = useMemo(() => splitNoteMarkdownSegments(now.body), [now.body])

  useEffect(() => {
    const el = open === 'title' ? line.current : open ? area.current : null
    if (!el) return
    if (document.activeElement !== el) el.focus()
    if (writing) acts.onWriting()
  }, [acts, open, writing])

  const leave = (e: FocusEvent) => {
    const to = e.relatedTarget
    if (to instanceof HTMLElement && (to === line.current || to === area.current || to.closest('[data-testid="markdown-mention-popover"]'))) return
    setMentioning(false)
    setField(null)
    if (now.title !== node.title || now.body !== (node.body_md ?? '')) acts.onWrite(node, now.title, now.body)
  }
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const over = e.key === 'Escape' ? !mentioning : e.key === 'Enter' && (e.metaKey || e.ctrlKey)
    if (!over) return
    e.stopPropagation()
    e.currentTarget.blur()
  }
  /** A click writes. Whoever moved the note, or pressed something in it, did not mean to. */
  const press = (e: MouseEvent, next: Field) => {
    const from = down.current
    down.current = null
    if (readOnly || e.shiftKey || (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 5)) return
    if ((e.target as Element | null)?.closest?.(PRESSED)) return
    setField(next)
  }

  if (open) return (
    <div className="weft-node-paper" onPointerDown={(e) => e.stopPropagation()}>
      <input ref={line} className="weft-node-name" value={now.title} placeholder={ct('noteTitle')} aria-label={ct('noteTitle')} data-testid={`canvas-note-title-${node.id}`}
        onFocus={() => setField('title')} onChange={(e) => setDraft({ ...now, title: e.target.value })} onBlur={leave}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); area.current?.focus() } else keys(e) }} />
      <textarea ref={area} className="weft-node-prose" value={now.body} placeholder={st('canvas.notePlaceholder')} aria-label={ct('noteEditorAria')} data-testid={`canvas-note-textarea-${node.id}`}
        onFocus={() => setField('body')} onChange={(e) => setDraft({ ...now, body: e.target.value })} onBlur={leave} onKeyDown={keys} />
      <MarkdownMentionPopover textareaRef={area} value={now.body} onChange={(body) => setDraft({ ...now, body })} enableSlash onOpenChange={setMentioning} />
    </div>
  )
  return (
    <div className="weft-node-paper" onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY } }}>
      {now.title && <h3 className="weft-node-name" onClick={(e) => press(e, 'title')}>{now.title}</h3>}
      <div className="weft-node-facts"><NodeMark node={node} /></div>
      <div className="weft-node-prose" data-testid={`canvas-note-view-${node.id}`} onClick={(e) => press(e, 'body')}>
        {segments.length === 0 ? <p>{st('canvas.notePlaceholder')}</p> : segments.map((part, i) => (part.kind === 'markdown'
          ? <WeftMarkdown key={`md-${i}`} content={part.content} compact showToolbar={false} hideMeta assetTitleMap={handlers.assetTitleMap} onAssetClick={handlers.onAssetClick} onEntityClick={handlers.onEntityClick} testId={`canvas-note-md-${node.id}-${i}`} />
          : <CanvasJsonPreview key={`json-${i}`} code={part.raw} lang={part.kind} />))}
      </div>
    </div>
  )
}
