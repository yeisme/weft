import { useMemo, useRef, useState, type RefObject } from 'react'
import { tokenizeMarkdownSource, type MarkdownTokenKind } from './markdownSyntaxHighlight'

const TOKEN_CLASS: Record<MarkdownTokenKind, string> = {
  plain: 'text-[var(--ink)]',
  'fm-fence': 'text-[var(--ink-3)]',
  'fm-key': 'text-[var(--syn-keyword)]',
  'fm-val': 'text-[var(--syn-string)]',
  comment: 'text-[var(--syn-comment)]',
  h1: 'text-[var(--signal)]',
  h2: 'text-[var(--syn-fn)]',
  h3: 'text-[var(--syn-keyword)]',
  fence: 'text-[var(--syn-fn)]',
  code: 'text-[var(--syn-string)] bg-[var(--bg-well)] rounded-[2px]',
  math: 'text-[var(--star)] bg-[var(--star-bg)] rounded-[2px]',
  ref: 'text-[var(--signal)] bg-[var(--signal-bg)] rounded-[2px]',
  link: 'text-[var(--syn-fn)] underline decoration-[color-mix(in_srgb,var(--syn-fn)_40%,transparent)]',
  quote: 'text-[var(--ink-2)]',
  'task-done': 'text-[var(--ok)]',
  'task-todo': 'text-[var(--star)]',
  bullet: 'text-[var(--signal)]',
  bold: 'text-[var(--syn-keyword)]',
  emph: 'text-[var(--ink-2)]',
  toc: 'text-[var(--signal)] bg-[var(--signal-bg)] rounded-[2px]',
}

interface MarkdownSourceEditorProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  disabled?: boolean
  placeholder?: string
  onChange: (nextValue: string) => void
}

/**
 * Pixel-locked synced-backdrop syntax highlighter for Source & Split Markdown modes.
 * Keeps `font-weight` and glyph geometry invariant between the transparent `<textarea>` and the
 * colorized `<pre aria-hidden>` layer so CJK + Latin cursor selection stays 100% aligned.
 */
export function MarkdownSourceEditor({
  textareaRef,
  value,
  disabled = false,
  placeholder,
  onChange,
}: MarkdownSourceEditorProps) {
  const backdropRef = useRef<HTMLPreElement>(null)
  const [cursorInfo, setCursorInfo] = useState<{ line: number; col: number }>({ line: 1, col: 1 })
  const tokenLines = useMemo(() => tokenizeMarkdownSource(value), [value])

  const syncScroll = () => {
    const ta = textareaRef.current
    const pre = backdropRef.current
    if (!ta || !pre) return
    pre.scrollTop = ta.scrollTop
    pre.scrollLeft = ta.scrollLeft
  }

  const updateCursor = () => {
    const ta = textareaRef.current
    if (!ta) return
    const pos = ta.selectionStart ?? 0
    const before = ta.value.slice(0, pos)
    const lineBreaks = before.split('\n')
    const line = lineBreaks.length
    const col = (lineBreaks[lineBreaks.length - 1]?.length ?? 0) + 1
    setCursorInfo((prev) => (prev.line === line && prev.col === col ? prev : { line, col }))
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        data-testid="build-source-status"
        className="flex h-7 shrink-0 items-center justify-between border-b border-[var(--line)] bg-[var(--bg-rail)]/75 px-4 font-mono text-[10px] text-[var(--ink-3)]"
      >
        <div className="flex items-center gap-3">
          <span className="tabular-nums">
            Ln {cursorInfo.line}, Col {cursorInfo.col}
          </span>
          <span className="hidden sm:inline">
            · Markdown + YAML + KaTeX + SVG
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--signal)]" />
            <span># / @</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--syn-string)]" />
            <span>Code</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--star)]" />
            <span>Math</span>
          </span>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <pre
          ref={backdropRef}
          aria-hidden="true"
          data-testid="build-source-highlight-layer"
          className="weft-source-metrics pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre-wrap break-words px-5 pt-4 pb-40 font-mono text-xs leading-relaxed text-[var(--ink)] select-none"
        >
          {tokenLines.map((spans, lineIdx) => (
            <span key={lineIdx}>
              {spans.length === 0 ? '\u200b' : spans.map((sp, i) => (
                <span key={i} className={TOKEN_CLASS[sp.kind]}>
                  {sp.text}
                </span>
              ))}
              {lineIdx < tokenLines.length - 1 ? '\n' : ''}
            </span>
          ))}
          {value.endsWith('\n') ? '\n\u200b' : ''}
        </pre>

        <textarea
          ref={textareaRef}
          data-testid="build-blueprint-textarea"
          value={value}
          disabled={disabled}
          spellCheck={false}
          onScroll={syncScroll}
          onClick={updateCursor}
          onKeyUp={updateCursor}
          onChange={(e) => {
            onChange(e.target.value)
            syncScroll()
            updateCursor()
          }}
          placeholder={placeholder}
          className="weft-bare-input weft-source-metrics weft-source-textarea relative z-[1] h-full min-h-0 w-full resize-none scroll-pb-40 bg-transparent px-5 pt-4 pb-40 font-mono text-xs leading-relaxed text-transparent caret-[var(--ink)] placeholder:text-[var(--ink-3)]"
        />
      </div>
    </div>
  )
}
