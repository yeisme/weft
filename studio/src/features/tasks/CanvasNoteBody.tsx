import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { Pencil, StickyNote } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import type { NonAssetEntityKind } from '../../components/markdown/markdownTokens'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { CanvasJsonPreview } from './CanvasJsonPreview'
import { splitNoteMarkdownSegments } from './canvasJsonModel'
import { useCanvasCopyT } from './canvasCopy'

export interface CanvasNoteBodyProps {
  node: CanvasNodeDTO
  readOnly: boolean
  noteBody: string
  autoFocusNote?: boolean
  assetTitleMap?: Record<string, string>
  onNoteAutoFocused?: () => void
  onNoteBodyChange: (body: string) => void
  onNoteBlur: () => void
  onOpenAsset?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
}

export function CanvasNoteBody({
  node,
  readOnly,
  noteBody,
  autoFocusNote = false,
  assetTitleMap,
  onNoteAutoFocused,
  onNoteBodyChange,
  onNoteBlur,
  onOpenAsset,
  onEntityClick,
}: CanvasNoteBodyProps) {
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const noteAria = ct('noteEditorAria')
  const noteTextareaRef = useRef<HTMLTextAreaElement>(null)
  const downPosRef = useRef<{ x: number; y: number } | null>(null)
  const [manualEditing, setManualEditing] = useState(false)
  const [mentionOpen, setMentionOpen] = useState(false)

  const isEditingNote = !readOnly && (manualEditing || autoFocusNote)

  useEffect(() => {
    if (!isEditingNote || readOnly) return
    const el = noteTextareaRef.current
    if (!el) return
    if (document.activeElement !== el) el.focus()
    if (autoFocusNote) onNoteAutoFocused?.()
  }, [autoFocusNote, isEditingNote, onNoteAutoFocused, readOnly])

  const noteSegments = useMemo(() => splitNoteMarkdownSegments(noteBody), [noteBody])

  const enterEditMode = () => {
    if (!readOnly) setManualEditing(true)
  }

  const handleViewClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (readOnly) return
    const down = downPosRef.current
    downPosRef.current = null
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return
    const target = e.target as HTMLElement | null
    if (target?.closest('button, a, [role="button"], pre')) return
    enterEditMode()
  }

  const handleTextareaBlur = (e: ReactFocusEvent<HTMLTextAreaElement>) => {
    const nextFocused = e.relatedTarget
    if (
      nextFocused instanceof HTMLElement &&
      nextFocused.closest('[data-testid="markdown-mention-popover"]')
    ) {
      return
    }
    setMentionOpen(false)
    setManualEditing(false)
    onNoteBlur()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1">
      {isEditingNote ? (
        <>
          <textarea
            ref={noteTextareaRef}
            value={noteBody}
            disabled={readOnly}
            data-testid={`canvas-note-textarea-${node.id}`}
            aria-label={noteAria}
            placeholder={st('canvas.notePlaceholder')}
            onPointerDown={(e) => e.stopPropagation()}
            onFocus={() => {
              if (!manualEditing) setManualEditing(true)
            }}
            onChange={(e) => onNoteBodyChange(e.target.value)}
            onBlur={handleTextareaBlur}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !mentionOpen) {
                e.stopPropagation()
                e.currentTarget.blur()
              }
            }}
            className="min-h-0 w-full flex-1 resize-none rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)]/80 p-1.5 text-[11.5px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--signal-border)] focus:outline-none"
          />
          <MarkdownMentionPopover
            textareaRef={noteTextareaRef}
            value={noteBody}
            onChange={onNoteBodyChange}
            enableSlash
            disabled={readOnly}
            onOpenChange={setMentionOpen}
          />
        </>
      ) : (
        <div
          data-testid={`canvas-note-view-${node.id}`}
          onPointerDown={(e) => {
            downPosRef.current = { x: e.clientX, y: e.clientY }
            if (!readOnly) {
              const target = e.target as HTMLElement | null
              if (!target?.closest('a, button, [role="button"], pre')) {
                e.stopPropagation()
              }
            }
          }}
          onClick={handleViewClick}
          onWheel={(e) => {
            if (e.currentTarget.scrollHeight > e.currentTarget.clientHeight) {
              e.stopPropagation()
            }
          }}
          className={`min-h-0 flex-1 space-y-1.5 overflow-y-auto rounded-[8px] pr-0.5 text-[11.5px] leading-relaxed text-[var(--ink)] ${
            readOnly ? '' : 'cursor-text'
          }`}
        >
          {noteSegments.length === 0 ? (
            <p className="text-[var(--ink-3)]">{st('canvas.notePlaceholder')}</p>
          ) : (
            noteSegments.map((seg, idx) =>
              seg.kind === 'markdown' ? (
                <WeftMarkdown
                  key={`md-${idx}`}
                  content={seg.content}
                  compact
                  showToolbar={false}
                  hideMeta
                  assetTitleMap={assetTitleMap}
                  onAssetClick={onOpenAsset}
                  onEntityClick={onEntityClick}
                  testId={`canvas-note-md-${node.id}-${idx}`}
                  className="text-[11.5px]"
                />
              ) : (
                <CanvasJsonPreview key={`json-${idx}`} code={seg.raw} lang={seg.kind} />
              ),
            )
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--ink-3)]">
        <span className="inline-flex items-center gap-1">
          <StickyNote className="h-2.5 w-2.5" />
          <span>{st('canvas.kindNote')}</span>
        </span>
        {!readOnly && !isEditingNote && (
          <button
            type="button"
            data-testid={`canvas-note-edit-${node.id}`}
            aria-label={st('canvas.editNote')}
            title={st('canvas.editNote')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              enterEditMode()
            }}
            className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] text-[var(--ink-3)] transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] md:opacity-0 md:group-hover/node:opacity-100 focus-visible:opacity-100 cursor-pointer"
          >
            <Pencil className="h-2.5 w-2.5" />
            <span>{st('canvas.editNote')}</span>
          </button>
        )}
      </div>
    </div>
  )
}
