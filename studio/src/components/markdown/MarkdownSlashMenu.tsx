import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  CheckSquare,
  ChevronRightSquare,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Info,
  Lightbulb,
  Minus,
  Music,
  Table2,
} from 'lucide-react'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useI18n, type TranslationKey, type TranslatorFn } from '../../i18n'
import { SlashCommandList, type SlashCommandItem } from './MarkdownMentionList'
import { MarkdownMentionPopover } from './MarkdownMentionPopover'
import { MarkdownSelectionBubble } from './MarkdownSelectionBubble'
import {
  detectMentionTrigger,
  measureTextareaCaretCoords,
  type MentionTrigger,
  type PopoverRect,
} from './mentionSources'

const MENU_WIDTH = 304
const MENU_HEIGHT = 330

interface SlashEntry {
  id: string
  labelKey: TranslationKey
  descKey: TranslationKey
  /** zh + en search terms so `/标题`, `/heading` and `/h2` all land on the same block. */
  keywords: string
  icon: SlashCommandItem['icon']
  build: (t: TranslatorFn) => { snippet: string; caretOffset?: number; openMention?: boolean }
}

const SLASH_ENTRIES: readonly SlashEntry[] = [
  {
    id: 'h1',
    labelKey: 'mdx.slash.h1',
    descKey: 'mdx.slash.h1Desc',
    keywords: 'h1 heading title 一级标题 标题 大标题',
    icon: Heading1,
    build: () => ({ snippet: '# ' }),
  },
  {
    id: 'h2',
    labelKey: 'mdx.slash.h2',
    descKey: 'mdx.slash.h2Desc',
    keywords: 'h2 heading subtitle 二级标题 副标题',
    icon: Heading2,
    build: () => ({ snippet: '## ' }),
  },
  {
    id: 'h3',
    labelKey: 'mdx.slash.h3',
    descKey: 'mdx.slash.h3Desc',
    keywords: 'h3 heading 三级标题 小标题',
    icon: Heading3,
    build: () => ({ snippet: '### ' }),
  },
  {
    id: 'checklist',
    labelKey: 'mdx.slash.checklist',
    descKey: 'mdx.slash.checklistDesc',
    keywords: 'todo task checklist checkbox 待办 任务 清单 勾选',
    icon: CheckSquare,
    build: () => ({ snippet: '- [ ] ' }),
  },
  {
    id: 'callout-note',
    labelKey: 'mdx.slash.calloutNote',
    descKey: 'mdx.slash.calloutNoteDesc',
    keywords: 'callout note info 提示块 说明 备注',
    icon: Info,
    build: () => ({ snippet: '> [!note]\n> ' }),
  },
  {
    id: 'callout-tip',
    labelKey: 'mdx.slash.calloutTip',
    descKey: 'mdx.slash.calloutTipDesc',
    keywords: 'callout tip hint 提示 技巧 小贴士',
    icon: Lightbulb,
    build: () => ({ snippet: '> [!tip]\n> ' }),
  },
  {
    id: 'callout-warn',
    labelKey: 'mdx.slash.calloutWarn',
    descKey: 'mdx.slash.calloutWarnDesc',
    keywords: 'callout warning warn caution 注意 警告 警示',
    icon: AlertTriangle,
    build: () => ({ snippet: '> [!warning]\n> ' }),
  },
  {
    id: 'toggle',
    labelKey: 'mdx.slash.toggle',
    descKey: 'mdx.slash.toggleDesc',
    keywords: 'toggle collapse collapsible details fold 折叠 展开 收起 折叠块',
    icon: ChevronRightSquare,
    // Caret lands on the (empty) title so the user can name the toggle right away.
    build: () => ({ snippet: '> [!note]- \n> ', caretOffset: 11 }),
  },
  {
    id: 'table',
    labelKey: 'mdx.slash.table',
    descKey: 'mdx.slash.tableDesc',
    keywords: 'table grid 表格',
    icon: Table2,
    build: (t) => {
      const snippet = `| ${t('mdx.slash.tableCol1')} | ${t('mdx.slash.tableCol2')} |\n| --- | --- |\n|  |  |`
      return { snippet, caretOffset: snippet.lastIndexOf('|  |') + 2 }
    },
  },
  {
    id: 'code',
    labelKey: 'mdx.slash.code',
    descKey: 'mdx.slash.codeDesc',
    keywords: 'code snippet block 代码 代码块',
    icon: Code2,
    build: () => ({ snippet: '```\n\n```', caretOffset: 4 }),
  },
  {
    id: 'divider',
    labelKey: 'mdx.slash.divider',
    descKey: 'mdx.slash.dividerDesc',
    keywords: 'divider hr line rule 分割线 分隔线',
    icon: Minus,
    build: () => ({ snippet: '---\n' }),
  },
  {
    id: 'asset',
    labelKey: 'mdx.slash.asset',
    descKey: 'mdx.slash.assetDesc',
    keywords: 'asset audio sound music embed image 音频 音乐 素材 引用 资产 图片',
    icon: Music,
    build: () => ({ snippet: '@', openMention: true }),
  },
]

/** Localised, filterable `/` catalogue. Exported so the filter rules are unit-testable. */
export function buildSlashItems(t: TranslatorFn, query = ''): SlashCommandItem[] {
  const q = query.trim().toLowerCase()
  return SLASH_ENTRIES.map((entry) => {
    const built = entry.build(t)
    return {
      id: entry.id,
      label: t(entry.labelKey),
      desc: t(entry.descKey),
      keywords: entry.keywords,
      icon: entry.icon,
      run: () => ({
        snippet: built.snippet,
        caretOffset: built.caretOffset ?? built.snippet.length,
        switchToMentionAsset: built.openMention,
      }),
    }
  }).filter(
    (item) =>
      !q ||
      item.id.includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q) ||
      item.keywords.toLowerCase().includes(q),
  )
}

export interface MarkdownSlashMenuProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (nextValue: string) => void
  disabled?: boolean
  onOpenChange?: (open: boolean) => void
}

export function MarkdownSlashMenu({
  textareaRef,
  value,
  onChange,
  disabled = false,
  onOpenChange,
}: MarkdownSlashMenuProps) {
  const { t } = useI18n()
  const menuRef = useRef<HTMLDivElement>(null)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const onOpenChangeRef = useRef(onOpenChange)
  const [trigger, setTrigger] = useState<MentionTrigger | null>(null)
  const [pos, setPos] = useState<PopoverRect>({ top: 80, left: 24, width: MENU_WIDTH })
  const [activeIndex, setActiveIndex] = useState(0)

  const items = trigger ? buildSlashItems(t, trigger.query) : []
  const safeIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0

  const close = useCallback(() => {
    setTrigger(null)
    onOpenChangeRef.current?.(false)
  }, [])

  const apply = useCallback(
    (item: SlashCommandItem, at: MentionTrigger) => {
      const result = item.run(() => '')
      const doc = valueRef.current
      onChangeRef.current(doc.slice(0, at.start) + result.snippet + doc.slice(at.end))
      close()
      const caret = at.start + result.caretOffset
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
  }, [disabled, textareaRef])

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
      role="listbox"
      aria-label={t('mdx.slash.title')}
      data-testid="markdown-slash-menu"
      onMouseDown={(e) => e.preventDefault()}
      style={{ top: pos.top, left: pos.left, width: pos.width }}
      className="fixed z-[70] rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-float)]"
    >
      <div className="mb-1.5 px-2 text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">
        {t('mdx.slash.title')}
      </div>
      {items.length === 0 ? (
        <div
          data-testid="markdown-slash-empty"
          className="rounded-[9px] border border-dashed border-[var(--line)] px-3 py-4 text-center text-[11px] text-[var(--ink-3)]"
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
