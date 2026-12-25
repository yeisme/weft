import type { HTMLAttributes, ReactNode } from 'react'
import { Check, PenLine } from 'lucide-react'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { isBlockHandle, LiveBlockGutter, type BlockAction } from './LiveBlockGutter'
import { blockRowSpacingClass, classifyLiveBlock, gutterTopOffsetClass } from './liveBlockLayout'
import { MarkdownEditorOverlays } from './MarkdownSlashMenu'

/** Aligns an active editing block with the exact `flex items-start` gutter column used by rendered blocks. */
export function LiveActiveBlockRow({
  draft,
  index,
  isFirstVisible,
  readOnly,
  pinned,
  canMoveUp,
  canMoveDown,
  onAction,
  handleProps,
  children,
}: {
  draft: string
  index: number
  isFirstVisible: boolean
  readOnly: boolean
  pinned: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  onAction: (action: BlockAction) => void
  handleProps: HTMLAttributes<HTMLButtonElement>
  children: ReactNode
}) {
  const kind = classifyLiveBlock(draft)
  return (
    <div data-md-active-row="" className={`group/blk relative flex items-start ${blockRowSpacingClass(kind, isFirstVisible)}`}>
      {!readOnly && (
        <LiveBlockGutter
          index={index}
          pinned={pinned}
          active
          offsetClass={gutterTopOffsetClass(kind)}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          onAction={onAction}
          handleProps={handleProps}
        />
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/**
 * The Markdown SOURCE surface of the active block: the raw textarea with its hint row, "Done" button
 * and `@` / `/` overlays. Paragraphs, headings, quotes and lists edit on the rich surface by default
 * (`LiveRichBlock`); everything else — code, callouts, tables, rules, asset cards — edits here, and
 * any block can be switched here with ⌘E. Extracted from `LiveMarkdownEditor` so the host stays
 * focused on block session state.
 */
export function LiveBlockEditor({
  draft,
  testSuffix,
  placeholder,
  readOnly,
  projectAssets,
  textareaRef,
  onChange,
  onKeyDown,
  onBlur,
  onDone,
  onToggleRich,
  onOverlayChange,
}: {
  draft: string
  testSuffix: string
  placeholder?: string
  readOnly: boolean
  projectAssets?: Parameters<typeof MarkdownEditorOverlays>[0]['projectAssets']
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  onChange: (next: string) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onBlur: () => void
  onDone: () => void
  /** Present when the draft can go back to the rich surface (⌘E). */
  onToggleRich?: () => void
  onOverlayChange: (open: boolean) => void
}) {
  const { mbt } = useMdBuildT()
  return (
    <div
      data-testid={`live-md-active-${testSuffix}`}
      data-surface="source"
      className="rounded-[11px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 shadow-[var(--shadow-card)]"
    >
      <textarea
        ref={textareaRef}
        data-testid="live-md-block-textarea"
        aria-label={mbt('live.blockEditAria')}
        rows={Math.max(1, draft.split('\n').length)}
        value={draft}
        placeholder={placeholder || mbt('live.emptyHint')}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={(e) => { if (!isBlockHandle(e.relatedTarget)) onBlur() }}
        className="w-full resize-none overflow-hidden bg-transparent font-mono text-[13px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
      />
      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-1.5 text-[10px] text-[var(--ink-3)]">
        <span className="truncate">{mbt('live.editingHint')}</span>
        <span className="flex shrink-0 items-center gap-1">
          {onToggleRich && (
            <button
              type="button"
              data-testid="live-md-rich-toggle"
              title={mbt('live.richToggle')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onToggleRich}
              className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
            >
              <PenLine className="h-2.5 w-2.5" />
              <span>{mbt('live.richToggle')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="live-md-done-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onDone}
            className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Check className="h-2.5 w-2.5" />
            <span>{mbt('live.doneEditing')}</span>
          </button>
        </span>
      </div>
      <MarkdownEditorOverlays
        textareaRef={textareaRef}
        value={draft}
        onChange={onChange}
        projectAssets={projectAssets}
        disabled={readOnly}
        onOverlayChange={onOverlayChange}
      />
    </div>
  )
}
