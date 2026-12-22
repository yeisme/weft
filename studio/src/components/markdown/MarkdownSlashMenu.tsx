import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { BookmarkPicker } from './BookmarkPicker'
import { SlashCommandList, type SlashCommandItem } from './MarkdownMentionList'
import { MarkdownMentionPopover } from './MarkdownMentionPopover'
import { MarkdownSelectionBubble } from './MarkdownSelectionBubble'
import {
  detectMentionTrigger,
  measureTextareaCaretCoords,
  type MentionTrigger,
  type PopoverRect,
} from './mentionSources'
import { useSlashCatalog } from './slashCatalog'

export { buildSlashItems } from './slashCatalog'

const MENU_WIDTH = 304
const MENU_HEIGHT = 330

export interface MarkdownSlashMenuProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (nextValue: string) => void
  projectAssets?: ProjectAssetLinkDTO[]
  disabled?: boolean
  onOpenChange?: (open: boolean) => void
}

/** Live-editor `/` menu (#30): shared catalogue + inline `/bookmark` web-clip picker. */
export function MarkdownSlashMenu({
  textareaRef,
  value,
  onChange,
  projectAssets,
  disabled = false,
  onOpenChange,
}: MarkdownSlashMenuProps) {
  const { t } = useI18n()
  const catalog = useSlashCatalog()
  const menuRef = useRef<HTMLDivElement>(null)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const onOpenChangeRef = useRef(onOpenChange)
  const [trigger, setTrigger] = useState<MentionTrigger | null>(null)
  const [bookmarkPicking, setBookmarkPicking] = useState(false)
  const [pos, setPos] = useState<PopoverRect>({ top: 80, left: 24, width: MENU_WIDTH })
  const [activeIndex, setActiveIndex] = useState(0)

  const items = trigger ? catalog(trigger.query) : []
  const safeIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0

  const close = useCallback(() => {
    setTrigger(null)
    setBookmarkPicking(false)
    onOpenChangeRef.current?.(false)
  }, [])

  const apply = useCallback(
    (item: SlashCommandItem, at: MentionTrigger) => {
      const result = item.run(() => '')
      const doc = valueRef.current
      onChangeRef.current(doc.slice(0, at.start) + result.snippet + doc.slice(at.end))
      const caret = at.start + result.caretOffset
      if (result.switchToBookmark) {
        // Keep the menu open as a web-clip picker anchored to the (now empty) trigger.
        setBookmarkPicking(true)
        requestAnimationFrame(() => textareaRef.current?.focus())
        return
      }
      close()
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(caret, caret)
        // Hand the freshly inserted `@` to the mention popover so the asset picker opens.
        if (result.switchToMentionAsset) el.dispatchEvent(new Event('input', { bubbles: true }))
      })
    },
    [close, textareaRef],
  )

  const applyBookmark = useCallback(
    (snippet: string) => {
      if (!trigger) return
      const doc = valueRef.current
      const insertion = `${snippet}\n`
      const caret = trigger.start + insertion.length
      onChangeRef.current(doc.slice(0, trigger.start) + insertion + doc.slice(trigger.end))
      close()
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(caret, caret)
      })
    },
    [close, trigger, textareaRef],
  )

  const latest = useRef({ trigger, items, safeIndex, apply, close })
  useEffect(() => {
    valueRef.current = value
    onChangeRef.current = onChange
    onOpenChangeRef.current = onOpenChange
    latest.current = { trigger, items, safeIndex, apply, close }
  })

  useEffect(() => {
    const el = textareaRef.current
    if (!el || disabled) return

    const sync = () => {
      const found = detectMentionTrigger(el.value, el.selectionStart ?? el.value.length, true)
      const next = found?.mode === 'slash' ? found : null
      const prev = latest.current.trigger
      if (!next) {
        if (prev) {
          setTrigger(null)
          setBookmarkPicking(false)
          onOpenChangeRef.current?.(false)
        }
        return
      }
      if (prev?.query !== next.query) setActiveIndex(0)
      setTrigger(next)
      setPos(measureTextareaCaretCoords(el, next.end, MENU_WIDTH, MENU_HEIGHT))
      if (!prev) onOpenChangeRef.current?.(true)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const state = latest.current
      if (!state.trigger) return
      if (bookmarkPicking) {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          state.close()
        }
        return
      }
      const count = state.items.length
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        state.close()
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && count > 0) {
        e.preventDefault()
        e.stopPropagation()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setActiveIndex((state.safeIndex + step + count) % count)
      } else if ((e.key === 'Enter' || e.key === 'Tab') && count > 0) {
        e.preventDefault()
        e.stopPropagation()
        state.apply(state.items[state.safeIndex], state.trigger)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (!['ArrowDown', 'ArrowUp', 'Escape', 'Enter', 'Tab'].includes(e.key)) sync()
    }

    el.addEventListener('input', sync)
    el.addEventListener('change', sync)
    el.addEventListener('click', sync)
    el.addEventListener('keydown', onKeyDown)
    el.addEventListener('keyup', onKeyUp)
    return () => {
      el.removeEventListener('input', sync)
      el.removeEventListener('change', sync)
      el.removeEventListener('click', sync)
      el.removeEventListener('keydown', onKeyDown)
      el.removeEventListener('keyup', onKeyUp)
    }
  }, [bookmarkPicking, disabled, textareaRef])

  useEffect(() => {
    if (!trigger) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!menuRef.current?.contains(target) && !textareaRef.current?.contains(target)) close()
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [close, textareaRef, trigger])

  if (disabled || !trigger) return null

  const menu = (
    <div
      ref={menuRef}
      role={bookmarkPicking ? undefined : 'listbox'}
      aria-label={bookmarkPicking ? undefined : t('mdx.slash.title')}
      data-testid="markdown-slash-menu"
      onMouseDown={(e) => e.preventDefault()}
      style={{ top: pos.top, left: pos.left, width: pos.width }}
      className="weft-editor-float at-float fixed z-[70] rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-float)]"
    >
      {bookmarkPicking ? (
        <BookmarkPicker
          assets={projectAssets ?? []}
          onPick={applyBookmark}
          onCancel={close}
        />
      ) : (
        <>
          <div className="mb-1.5 px-2 text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">
            {t('mdx.slash.title')}
          </div>
          {items.length === 0 ? (
            <div
              data-testid="markdown-slash-empty"
              className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-4 text-center text-[11px] text-[var(--ink-3)]"
            >
              {t('mdx.slash.empty')}
            </div>
          ) : (
            <SlashCommandList
              items={items}
              activeIndex={safeIndex}
              onHoverIndex={setActiveIndex}
              onSelect={(item) => apply(item, trigger)}
            />
          )}
          <div className="mt-1.5 border-t border-[var(--line)] px-2 pt-1.5 text-[10px] text-[var(--ink-3)]">
            {t('mdx.slash.kbdHint')}
          </div>
        </>
      )}
    </div>
  )
  return typeof document !== 'undefined' ? createPortal(menu, document.body) : menu
}

export interface MarkdownEditorOverlaysProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (nextValue: string) => void
  projectAssets?: ProjectAssetLinkDTO[]
  disabled?: boolean
  /** Fires while the `@` picker or `/` menu is open so the host can keep the editor focused. */
  onOverlayChange?: (open: boolean) => void
}

/** `@` mention picker + `/` block menu + selection bubble, all attached to one block textarea. */
export function MarkdownEditorOverlays({
  textareaRef,
  value,
  onChange,
  projectAssets,
  disabled = false,
  onOverlayChange,
}: MarkdownEditorOverlaysProps) {
  return (
    <>
      <MarkdownMentionPopover
        textareaRef={textareaRef}
        value={value}
        onChange={onChange}
        projectAssets={projectAssets}
        enableSlash={false}
        disabled={disabled}
        onOpenChange={onOverlayChange}
      />
      <MarkdownSlashMenu
        textareaRef={textareaRef}
        value={value}
        onChange={onChange}
        projectAssets={projectAssets}
        disabled={disabled}
        onOpenChange={onOverlayChange}
      />
      <MarkdownSelectionBubble
        textareaRef={textareaRef}
        value={value}
        onChange={onChange}
        disabled={disabled}
      />
    </>
  )
}
