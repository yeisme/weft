import {
  useCallback, useLayoutEffect, useRef, useState,
  type ClipboardEvent as ReactClipboardEvent, type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject,
} from 'react'
import { FileCode2 } from 'lucide-react'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { LiveLinkPopover } from './LiveLinkPopover'
import { RichContent } from './LiveRichContent'
import { MarkdownEditorOverlays } from './MarkdownSlashMenu'
import {
  backspaceInModel, enterInModel, firstTextOffset, parseRichBlock,
  richSignature, scanInlineFormats, type RichModel,
} from './richBlockModel'
import { deleteRichSelection, insertRichText, readRichSelection, richValue, writeRichSelection } from './richDom'
import { anchorOf, useRichLinkEditor } from './useRichLinkEditor'
import type { InlineMarkdownHandlers } from './WeftMarkdownInline'

export type RichCaret = 'start' | 'end' | { start: number; end: number }
export interface RichRange { start: number; end: number }

/** The editing host quacks like a `<textarea>` (value + offsets) so the `/` `@` overlays and bubble run on it. */
export interface RichSurface extends HTMLDivElement {
  value: string
  selectionStart: number
  selectionEnd: number
  setSelectionRange: (start: number, end: number) => void
}

export interface LiveRichBlockProps {
  draft: string
  testSuffix: string
  placeholder?: string
  readOnly: boolean
  projectAssets?: ProjectAssetLinkDTO[]
  inline: InlineMarkdownHandlers
  initialCaret: RichCaret
  initialLinkIndex?: number
  surfaceRef: RefObject<HTMLElement | null>
  onChange: (next: string, selection?: RichRange) => void
  onSplit: (before: string, after: string) => void
  onNavigate: (direction: 'up' | 'down') => boolean
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void
  onBlur: () => void
  onToggleSource: () => void
  onOverlayChange: (open: boolean) => void
  onTaskToggled?: (nextBlockDraft: string) => void
  compact?: boolean
  autoFocus?: boolean
  liveInlineFormat?: boolean
  chatEnterMode?: boolean
  onEnterSubmit?: () => void
  onEmptyBackspace?: () => boolean
  onFocus?: () => void
  onCompositionChange?: (composing: boolean) => void
  onCaretChange?: (caret: number) => void
}

interface View { md: string; key: number; model: RichModel; caret?: RichCaret }

function makeView(md: string, key: number, caret?: RichCaret): View {
  const model = parseRichBlock(md) ?? { kind: 'paragraph', level: 0, lines: [{ prefix: '', text: md }] }
  return { md, key, model, caret }
}

export function LiveRichBlock({
  draft, testSuffix, placeholder, readOnly, projectAssets, inline, initialCaret, initialLinkIndex,
  surfaceRef, onChange, onSplit, onNavigate, onKeyDown, onBlur, onToggleSource, onOverlayChange,
  onTaskToggled, compact = false, autoFocus = true, liveInlineFormat = false, chatEnterMode = false,
  onEnterSubmit, onEmptyBackspace, onFocus, onCompositionChange, onCaretChange,
}: LiveRichBlockProps) {
  const { mbt } = useMdBuildT()
  const [view, setView] = useState<View>(() => makeView(draft, 0, initialCaret))
  const wrapRef = useRef<HTMLDivElement>(null)
  const emittedRef = useRef(view.md)
  const modelRef = useRef(view.model)
  const overlayRef = useRef(false)
  const composingRef = useRef(false)
  const lastRange = useRef<RichRange>({ start: 0, end: 0 })
  const api = useRef({ sync: () => {} })
  const host = () => surfaceRef.current as HTMLDivElement | null

  // An edit that did not originate in this surface (the `/` / `@` menus, a format toggle): rebuild from it.
  if (draft !== view.md) setView(makeView(draft, view.key + 1, compact ? initialCaret : undefined))

  useLayoutEffect(() => {
    emittedRef.current = view.md
    modelRef.current = view.model
  })

  /** Reads the DOM back into Markdown and reports it; rebuilds the surface when the block kind changed. */
  const syncFromDom = useCallback(() => {
    const el = surfaceRef.current as HTMLDivElement | null
    if (!el) return
    const sel = readRichSelection(el)
    const md = sel?.md ?? richValue(el)
    const range = sel ? { start: sel.start, end: sel.end } : undefined
    if (range) lastRange.current = range
    const next = parseRichBlock(md)
    const inlineTokenChanged =
      liveInlineFormat &&
      next !== null &&
      !composingRef.current &&
      scanInlineFormats(md).length !== scanInlineFormats(emittedRef.current).length
    const rebuild =
      next !== null &&
      !composingRef.current &&
      (richSignature(next) !== richSignature(modelRef.current) || inlineTokenChanged)
    const changed = md !== emittedRef.current
    if (range) onCaretChange?.(range.start === range.end ? range.start : -1)
    if (!changed && !rebuild) return
    emittedRef.current = md
    setView((v) => (rebuild ? makeView(md, v.key + 1, range) : v.md === md ? v : { ...v, md }))
    if (changed) onChange(md, range)
  }, [liveInlineFormat, onCaretChange, onChange, surfaceRef])
  useLayoutEffect(() => {
    api.current.sync = syncFromDom
  })

  /** A structural edit decided by the model (Enter in a list, Backspace to unwrap …): rebuild with a known caret. */
  const commitStructural = (next: string, caret: number) => {
    emittedRef.current = next
    setView((v) => makeView(next, v.key + 1, { start: caret, end: caret }))
    onChange(next, { start: caret, end: caret })
  }

  // Textarea-compatible surface for the overlays: value, offsets and setSelectionRange over the live DOM.
  useLayoutEffect(() => {
    const el = surfaceRef.current as RichSurface | null
    if (!el) return
    el.setAttribute('contenteditable', readOnly ? 'false' : 'true')
    Object.defineProperties(el, {
      value: { configurable: true, get: () => richValue(el) },
      selectionStart: { configurable: true, get: () => (readRichSelection(el) ?? { ...lastRange.current }).start },
      selectionEnd: { configurable: true, get: () => (readRichSelection(el) ?? { ...lastRange.current }).end },
      setSelectionRange: { configurable: true, value: (start: number, end: number) => writeRichSelection(el, start, end) },
    })
  }, [readOnly, surfaceRef])

  // Focus + caret whenever a fresh surface mounts.
  useLayoutEffect(() => {
    const el = host()
    if (!el || readOnly || !autoFocus) return
    el.focus({ preventScroll: true })
    const c = view.caret
    if (c !== undefined) {
      const md = richValue(el)
      const start = c === 'start' ? firstTextOffset(view.model) : c === 'end' ? md.length : c.start
      writeRichSelection(el, start, typeof c === 'object' ? c.end : start)
      el.scrollIntoView?.({ block: 'nearest' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per mounted surface (`view.key`)
  }, [view.key])

  const { link, setLink, closeLink, applyHref, unlink } = useRichLinkEditor(surfaceRef, syncFromDom, initialLinkIndex)

  const toggleTask = useCallback((item: HTMLElement, checked: boolean) => {
    item.dataset.mdPrefix = (item.dataset.mdPrefix ?? '').replace(/\[[ xX]\]/, checked ? '[x]' : '[ ]')
    const text = item.querySelector('[data-md-task-text]')
    text?.classList.toggle('line-through', checked)
    text?.classList.toggle('text-[var(--ink-3)]', checked)
    api.current.sync()
    const el = surfaceRef.current as HTMLDivElement | null
    if (el && onTaskToggled) onTaskToggled(richValue(el))
  }, [onTaskToggled, surfaceRef])

  const trackOverlay = (open: boolean) => {
    overlayRef.current = open
    onOverlayChange(open)
  }

  const handleEnter = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = host()
    if (!el) return
    if (readRichSelection(el)?.start !== readRichSelection(el)?.end) deleteRichSelection(el)
    const sel = readRichSelection(el)
    const model = sel ? parseRichBlock(sel.md) : null
    if (!sel || !model) return
    if (chatEnterMode && !e.shiftKey && model.kind !== 'ul' && model.kind !== 'ol') {
      onEnterSubmit?.()
      return
    }
    const result = enterInModel(model, sel.start)
    if (result.type === 'draft') commitStructural(result.edit.draft, result.edit.caret)
    else if (result.type === 'split') onSplit(result.before, result.after)
    else if (chatEnterMode && e.shiftKey) onSplit(sel.md, '')
  }

  const handleBackspace = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const el = host()
    const sel = el ? readRichSelection(el) : null
    const model = sel ? parseRichBlock(sel.md) : null
    if (!sel || !model || sel.start !== sel.end) return
    if (model.kind === 'paragraph' && sel.start === 0 && onEmptyBackspace?.()) {
      e.preventDefault()
      return
    }
    const result = backspaceInModel(model, sel.start)
    if (result === null) return
    e.preventDefault()
    if (result !== 'noop') commitStructural(result.draft, result.caret)
  }

  const handleArrow = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const el = host()
    const sel = el ? readRichSelection(el) : null
    if (!sel || sel.start !== sel.end) return
    const model = parseRichBlock(sel.md)
    const atStart = sel.start <= (model ? firstTextOffset(model) : 0)
    const atEnd = sel.end >= sel.md.length
    if ((e.key === 'ArrowUp' && atStart && onNavigate('up')) || (e.key === 'ArrowDown' && atEnd && onNavigate('down'))) {
      e.preventDefault()
    }
  }

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.defaultPrevented) return
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey
    if (overlayRef.current) {
      // A `/` or `@` menu is open: it owns Enter (and an empty menu must not leak a newline).
      if (e.key === 'Enter' && plain) e.preventDefault()
      return
    }
    if (e.key === 'Enter' && plain) handleEnter(e)
    else if (e.key === 'Backspace' && plain) handleBackspace(e)
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && plain && !e.shiftKey) handleArrow(e)
    else onKeyDown(e)
  }

  const handlePaste = (e: ReactClipboardEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = host()
    const text = e.clipboardData?.getData('text/plain').replace(/\r\n/g, '\n')
    if (!el || !text) return
    const sel = readRichSelection(el)
    const url = text.trim()
    if (sel && sel.start !== sel.end && /^https?:\/\/\S+$/i.test(url)) {
      // A URL pasted over a selection turns the selection into a link.
      const label = sel.md.slice(sel.start, sel.end)
      commitStructural(`${sel.md.slice(0, sel.start)}[${label}](${url})${sel.md.slice(sel.end)}`, sel.start + label.length + url.length + 4)
    } else if (insertRichText(el, text)) {
      syncFromDom()
    }
  }

  // Capture phase: the renderer's own `<a onClick={stopPropagation}>` would swallow a bubbling click.
  const handleClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    const anchor = anchorOf(e.target as Node)
    if (!anchor || !host()?.contains(anchor)) return
    e.preventDefault() // a click in the editing surface places the caret; it never navigates
    if (e.metaKey || e.ctrlKey) setLink({ anchor, mode: 'edit' })
  }

  const handleBlur = (e: ReactFocusEvent<HTMLDivElement>) => {
    if (link || overlayRef.current) return // the link popover and the `/` `@` menus may hold focus
    if (e.relatedTarget && wrapRef.current?.contains(e.relatedTarget as Node)) return
    onBlur()
  }

  const syncCaret = () => {
    const el = host()
    const sel = el ? readRichSelection(el) : null
    if (sel) {
      lastRange.current = { start: sel.start, end: sel.end }
      onCaretChange?.(sel.start === sel.end ? sel.start : -1)
    }
  }

  const empty = view.md === ''
  return (
    <div
      ref={wrapRef}
      data-testid={`live-md-active-${testSuffix}`}
      data-surface="rich"
      className={
        compact
          ? 'group/rich relative'
          : 'group/rich relative rounded-[8px] bg-[color-mix(in_srgb,var(--bg-surface)_72%,transparent)] px-2.5 py-0.5 transition-colors before:pointer-events-none before:absolute before:inset-y-1 before:left-0 before:w-[2px] before:rounded-full before:bg-[var(--signal)]/55'
      }
    >
      <div className="relative flex min-h-0 flex-col">
        {empty && (
          <div aria-hidden="true" data-testid="live-md-rich-placeholder" className={`${compact ? 'weft-prose weft-composer-prose' : 'weft-prose'} pointer-events-none absolute inset-x-0 top-0 select-none`}>
            <p className="text-[var(--ink-3)]">{placeholder || mbt('live.emptyHint')}</p>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <div
            ref={surfaceRef as RefObject<HTMLDivElement | null>}
            data-testid="live-md-rich-editor"
            role="textbox"
            aria-multiline="true"
            aria-label={mbt('live.richEditAria')}
            spellCheck
            onInput={() => syncFromDom()}
            onKeyDown={handleKeyDown}
            onKeyUp={syncCaret}
            onClick={syncCaret}
            onFocus={onFocus}
            onPaste={handlePaste}
            onClickCapture={handleClickCapture}
            onBlur={handleBlur}
            onCompositionStart={() => {
              composingRef.current = true
              onCompositionChange?.(true)
            }}
            onCompositionEnd={() => {
              composingRef.current = false
              onCompositionChange?.(false)
              syncFromDom()
            }}
            // The global `:focus-visible` halo (box-shadow) would be clipped to two stray lines by the scroller;
            // focus is shown by the block's own ring (`focus-within` on the wrapper) instead.
            className={`${compact ? 'weft-prose weft-composer-prose min-h-[1.45em]' : 'weft-prose min-h-[1.7em]'} cursor-text outline-none focus-visible:shadow-none`}
          >
            <RichContent key={view.key} model={view.model} handlers={inline} onToggleTask={toggleTask} />
          </div>
        </div>
      </div>
      {!compact && (
        <>
          <button
            type="button"
            data-testid="live-md-source-toggle"
            aria-label={mbt('live.sourceToggle')}
            title={mbt('live.sourceToggle')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onToggleSource}
            className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] hover:opacity-100 focus-visible:opacity-100 group-hover/rich:opacity-75 cursor-pointer"
          >
            <FileCode2 className="h-3.5 w-3.5" />
          </button>
          <MarkdownEditorOverlays
            textareaRef={surfaceRef as unknown as RefObject<HTMLTextAreaElement | null>}
            value={view.md}
            onChange={(next) => onChange(next)}
            projectAssets={projectAssets}
            disabled={readOnly}
            onOverlayChange={trackOverlay}
          />
        </>
      )}
      {link && (
        <LiveLinkPopover
          anchor={link.anchor}
          mode={link.mode}
          onModeChange={(mode) => setLink({ anchor: link.anchor, mode })}
          onApply={applyHref}
          onUnlink={unlink}
          onClose={closeLink}
        />
      )}
    </div>
  )
}
