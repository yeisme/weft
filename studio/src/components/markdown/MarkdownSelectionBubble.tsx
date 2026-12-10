import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Bold, Code, Highlighter, Italic, Link2, Sparkles, Strikethrough } from 'lucide-react'
import { useI18n, type TranslationKey } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { measureTextareaCaretCoords } from './mentionSources'

const BUBBLE_WIDTH = 252
const BUBBLE_HEIGHT = 36

export interface TextEdit {
  value: string
  start: number
  end: number
}

/**
 * Toggles an inline marker pair around `[start, end)`: wraps the selection, or unwraps it when the
 * markers are already inside or directly outside the selection. A lone `*` never unwraps half of
 * a `**bold**` pair, so italic and bold compose.
 */
export function toggleInlineMarker(
  value: string,
  start: number,
  end: number,
  open: string,
  close = open,
): TextEdit {
  const selected = value.slice(start, end)
  const singleStar = open === '*'

  const insideWrapped =
    selected.length > open.length + close.length &&
    selected.startsWith(open) &&
    selected.endsWith(close) &&
    !(singleStar && selected.startsWith('**'))
  if (insideWrapped) {
    const inner = selected.slice(open.length, selected.length - close.length)
    return { value: value.slice(0, start) + inner + value.slice(end), start, end: start + inner.length }
  }

  const outsideWrapped =
    start >= open.length &&
    value.slice(start - open.length, start) === open &&
    value.slice(end, end + close.length) === close &&
    !(singleStar && (value[start - 2] === '*' || value[end + 1] === '*'))
  if (outsideWrapped) {
    return {
      value: value.slice(0, start - open.length) + selected + value.slice(end + close.length),
      start: start - open.length,
      end: end - open.length,
    }
  }

  return {
    value: value.slice(0, start) + open + selected + close + value.slice(end),
    start: start + open.length,
    end: end + open.length,
  }
}

/** `[selection](https://)` with the placeholder URL selected; a selected URL becomes the target. */
export function wrapAsLink(value: string, start: number, end: number): TextEdit {
  const selected = value.slice(start, end)
  if (/^https?:\/\/\S+$/.test(selected)) {
    const next = `${value.slice(0, start)}[](${selected})${value.slice(end)}`
    return { value: next, start: start + 1, end: start + 1 }
  }
  const placeholder = 'https://'
  const urlStart = start + selected.length + 3
  return {
    value: `${value.slice(0, start)}[${selected}](${placeholder})${value.slice(end)}`,
    start: urlStart,
    end: urlStart + placeholder.length,
  }
}

const FORMAT_ACTIONS: ReadonlyArray<{
  id: string
  label: TranslationKey
  icon: typeof Bold
  edit: (value: string, start: number, end: number) => TextEdit
  accent?: boolean
}> = [
  { id: 'bold', label: 'mdx.bubble.bold', icon: Bold, edit: (v, s, e) => toggleInlineMarker(v, s, e, '**') },
  { id: 'italic', label: 'mdx.bubble.italic', icon: Italic, edit: (v, s, e) => toggleInlineMarker(v, s, e, '*') },
  { id: 'code', label: 'mdx.bubble.code', icon: Code, edit: (v, s, e) => toggleInlineMarker(v, s, e, '`') },
  { id: 'strike', label: 'mdx.bubble.strike', icon: Strikethrough, edit: (v, s, e) => toggleInlineMarker(v, s, e, '~~') },
  { id: 'highlight', label: 'mdx.highlight', icon: Highlighter, edit: (v, s, e) => toggleInlineMarker(v, s, e, '=='), accent: true },
  { id: 'link', label: 'mdx.bubble.link', icon: Link2, edit: wrapAsLink },
]

export interface MarkdownSelectionBubbleProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (nextValue: string) => void
  disabled?: boolean
}

export function MarkdownSelectionBubble({
  textareaRef,
  value,
  onChange,
  disabled = false,
}: MarkdownSelectionBubbleProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const [sel, setSel] = useState<{ start: number; end: number } | null>(null)
  const [pos, setPos] = useState({ top: 0, left: 0 })

  useEffect(() => {
    valueRef.current = value
    onChangeRef.current = onChange
  })

  useEffect(() => {
    const el = textareaRef.current
    if (!el || disabled) return

    const sync = () => {
      const { selectionStart: start, selectionEnd: end } = el
      if (start === null || end === null || end <= start || !el.value.slice(start, end).trim()) {
        setSel(null)
        return
      }
      const caret = measureTextareaCaretCoords(el, start, BUBBLE_WIDTH, 0)
      const lineHeight = Number.parseFloat(window.getComputedStyle(el).lineHeight) || 20
      const above = caret.top - 6 - lineHeight - BUBBLE_HEIGHT - 8
      setPos({ top: above >= 8 ? above : caret.top, left: caret.left })
      setSel({ start, end })
    }
    const syncIfFocused = () => {
      if (document.activeElement === el) sync()
    }

    el.addEventListener('select', sync)
    el.addEventListener('mouseup', sync)
    el.addEventListener('keyup', sync)
    el.addEventListener('input', sync)
    document.addEventListener('selectionchange', syncIfFocused)
    return () => {
      el.removeEventListener('select', sync)
      el.removeEventListener('mouseup', sync)
      el.removeEventListener('keyup', sync)
      el.removeEventListener('input', sync)
      document.removeEventListener('selectionchange', syncIfFocused)
    }
  }, [disabled, textareaRef])

  if (disabled || !sel) return null

  const applyEdit = (edit: TextEdit) => {
    onChangeRef.current(edit.value)
    setSel(edit.end > edit.start ? { start: edit.start, end: edit.end } : null)
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(edit.start, edit.end)
    })
  }

  const polish = () => {
    const text = valueRef.current.slice(sel.start, sel.end)
    useUIStore.setState((s) => ({
      floatingComposerOpen: true,
      agentContextPrompt: t('mdx.bubble.polishPrompt', { text }),
      agentFocusNonce: s.agentFocusNonce + 1,
    }))
    pushToast({ tone: 'info', title: t('mdx.bubble.polishToast') })
    setSel(null)
  }

  const buttonClass =
    'flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer'

  const bubble = (
    <div
      role="toolbar"
      aria-label={t('mdx.bubble.aria')}
      data-testid="md-bubble"
      onMouseDown={(e) => e.preventDefault()}
      style={{ top: pos.top, left: pos.left }}
      className="weft-glass-float fixed z-[70] flex items-center gap-0.5 rounded-[11px] border border-[var(--line-strong)] p-1"
    >
      {FORMAT_ACTIONS.map(({ id, label, icon: Icon, edit, accent }) => (
        <button
          key={id}
          type="button"
          data-testid={`md-bubble-${id}`}
          title={t(label)}
          aria-label={t(label)}
          onClick={() => applyEdit(edit(valueRef.current, sel.start, sel.end))}
          className={`${buttonClass} ${accent ? '!text-[var(--star)]' : ''}`}
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
      <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-[var(--line)]" />
      <button
        type="button"
        data-testid="md-bubble-polish"
        title={t('mdx.bubble.polish')}
        aria-label={t('mdx.bubble.polish')}
        onClick={polish}
        className="inline-flex h-6 items-center gap-1 rounded-[7px] px-1.5 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <Sparkles className="h-3 w-3" />
        <span>{t('mdx.bubble.polish')}</span>
      </button>
    </div>
  )
  return typeof document !== 'undefined' ? createPortal(bubble, document.body) : bubble
}
