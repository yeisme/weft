import { Check } from 'lucide-react'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { MarkdownEditorOverlays } from './MarkdownSlashMenu'

/**
 * The active block textarea with its hint row, "Done" button and `@` / `/` overlays. Extracted
 * from `LiveMarkdownEditor` so the host stays focused on block session state.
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
  onOverlayChange: (open: boolean) => void
}) {
  const { mbt } = useMdBuildT()
  return (
    <div
      data-testid={`live-md-active-${testSuffix}`}
      className="my-1.5 rounded-[11px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 shadow-xs transition-all"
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
        onBlur={onBlur}
        className="w-full resize-none overflow-hidden bg-transparent font-mono text-[13px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
      />
      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-1.5 text-[10px] text-[var(--ink-3)]">
        <span className="truncate">{mbt('live.editingHint')}</span>
        <button
          type="button"
          data-testid="live-md-done-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onDone}
          className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
        >
          <Check className="h-2.5 w-2.5" />
          <span>{mbt('live.doneEditing')}</span>
        </button>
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
