import { useEffect, useRef, useState, type DragEvent, type HTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { useIsMobile } from '../../app/useIsMobile'
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Clipboard,
  Code2,
  Copy,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Info,
  List,
  Pilcrow,
  Plus,
  Quote,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useI18n, type TranslationKey } from '../../i18n'
import { useM20EditorT, type M20EditorCopyKey } from '../../i18n/m20EditorCopy'
import type { SourceBlockKind } from './liveMarkdownBlocks'

export type BlockAction =
  | { type: 'insert' }
  | { type: 'move'; delta: -1 | 1 }
  | { type: 'convert'; kind: SourceBlockKind }
  | { type: 'copy' }
  | { type: 'duplicate' }
  | { type: 'delete' }

const DRAG_MIME = 'application/x-weft-md-block'
const MENU_WIDTH = 208
const MENU_HEIGHT = 480

const TURN_INTO: ReadonlyArray<{ kind: SourceBlockKind; label?: TranslationKey; m20Label?: M20EditorCopyKey; icon: LucideIcon }> = [
  { kind: 'paragraph', label: 'mdx.gutter.text', icon: Pilcrow },
  { kind: 'h1', label: 'mdx.gutter.h1', icon: Heading1 },
  { kind: 'h2', label: 'mdx.gutter.h2', icon: Heading2 },
  { kind: 'h3', label: 'mdx.gutter.h3', icon: Heading3 },
  { kind: 'bullet', m20Label: 'block.turnBullet', icon: List },
  { kind: 'checklist', label: 'mdx.gutter.checklist', icon: CheckSquare },
  { kind: 'callout', label: 'mdx.gutter.callout', icon: Info },
  { kind: 'quote', label: 'mdx.gutter.quote', icon: Quote },
  { kind: 'code', label: 'mdx.gutter.code', icon: Code2 },
]

/** Going from the text to its own handle, or into the menu that opens there, is not leaving the block. */
export const isBlockHandle = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('[data-md-block-menu], [data-md-gutter]'))

const menuItems = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>('[data-md-block-menu] [role="menuitem"]:not(:disabled)'),
  )

export interface DropTarget {
  index: number
  after: boolean
}

/** HTML5 drag-and-drop reorder state shared by the grip handles and the block drop zones. */
export function useBlockReorder(onMove: (from: number, to: number) => void) {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<DropTarget | null>(null)

  const end = () => {
    setDragFrom(null)
    setDropAt(null)
  }
  const isAfter = (e: DragEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return e.clientY > rect.top + rect.height / 2
  }

  return {
    dragFrom,
    dropAt,
    handleProps: (index: number): HTMLAttributes<HTMLButtonElement> => ({
      draggable: true,
      onDragStart: (e) => {
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData(DRAG_MIME, String(index))
        }
        setDragFrom(index)
      },
      onDragEnd: end,
    }),
    targetProps: (index: number): HTMLAttributes<HTMLElement> => ({
      onDragOver: (e) => {
        if (dragFrom === null) return
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
        const after = isAfter(e)
        setDropAt((prev) => (prev?.index === index && prev.after === after ? prev : { index, after }))
      },
      onDrop: (e) => {
        if (dragFrom === null) return
        e.preventDefault()
        const slot = index + (isAfter(e) ? 1 : 0)
        const to = slot > dragFrom ? slot - 1 : slot
        const from = dragFrom
        end()
        if (to !== from) onMove(from, to)
      },
    }),
  }
}

export interface LiveBlockGutterProps {
  index: number
  /** Frontmatter stays on top: no drag, move, convert or duplicate. */
  pinned?: boolean
  /** Keeps handles gently visible while this block is actively being edited. */
  active?: boolean
  /** First-line vertical alignment padding matching the owning block's visual kind. */
  offsetClass?: string
  canMoveUp: boolean
  canMoveDown: boolean
  onAction: (action: BlockAction) => void
  handleProps?: HTMLAttributes<HTMLButtonElement>
}

export function LiveBlockGutter({
  index,
  pinned = false,
  active = false,
  offsetClass = 'pt-[4px]',
  canMoveUp,
  canMoveDown,
  onAction,
  handleProps,
}: LiveBlockGutterProps) {
  const { t } = useI18n()
  const mobile = useIsMobile()
  const mt = useM20EditorT()
  const gripRef = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null)

  useEffect(() => {
    if (!menu) return
    menuItems()[0]?.focus()
    // Closing without choosing puts the cursor back into the block it came from.
    const close = () => {
      setMenu(null)
      gripRef.current?.closest('[data-md-active-row]')?.querySelector<HTMLElement>('[contenteditable="true"], textarea')?.focus()
    }
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Element | null
      if (!target?.closest('[data-md-block-menu]') && !gripRef.current?.contains(target)) close()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menu])

  const toggleMenu = () => {
    if (menu) {
      setMenu(null)
      return
    }
    const rect = gripRef.current?.getBoundingClientRect()
    if (!rect) return
    const fitsBelow = rect.bottom + 4 + MENU_HEIGHT <= window.innerHeight - 12
    setMenu({
      top: fitsBelow ? rect.bottom + 4 : Math.max(12, rect.top - MENU_HEIGHT - 4),
      left: Math.max(12, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 12)),
    })
  }
  const run = (action: BlockAction) => {
    setMenu(null)
    onAction(action)
  }

  const itemClass = 'weft-menu-row !min-h-[30px] max-md:!min-h-11'
  const gutterButton =
    'flex h-5 w-5 items-center justify-center rounded-[5px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] cursor-pointer'

  return (
    <div
      data-testid={`md-block-gutter-${index}`}
      data-md-gutter=""
      data-open={menu ? 'true' : 'false'}
      data-active={active ? 'true' : 'false'}
      onKeyDown={(e) => {
        // Keep Enter/Space on gutter controls from bubbling into the block's click-to-edit handler.
        e.stopPropagation()
        if (e.key === 'Escape') {
          setMenu(null)
          if (!active) gripRef.current?.focus()
        } else if (menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault()
          const items = menuItems()
          if (items.length === 0) return
          const at = items.indexOf(document.activeElement as HTMLElement)
          const step = e.key === 'ArrowDown' ? 1 : -1
          items[(at + step + items.length) % items.length]?.focus()
        }
      }}
      className={`flex w-11 shrink-0 items-center justify-end gap-0.5 pr-1.5 opacity-0 max-md:not-data-[active=true]:not-data-[open=true]:hidden max-md:absolute max-md:z-10 max-md:top-0 max-md:-left-2.5 max-md:w-5 max-md:justify-center max-md:pr-0 max-md:opacity-100 transition-opacity duration-[var(--dur-micro)] group-hover/blk:opacity-100 group-focus-within/blk:opacity-100 data-[active=true]:opacity-75 data-[open=true]:opacity-100 ${offsetClass}`}
    >
      {!mobile && (
        <button
          type="button"
          data-testid={`md-block-insert-${index}`}
          title={t('mdx.gutter.insert')}
          aria-label={t('mdx.gutter.insert')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation()
            run({ type: 'insert' })
          }}
          className={gutterButton}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        ref={gripRef}
        type="button"
        data-testid={`md-block-handle-${index}`}
        title={t('mdx.gutter.drag')}
        aria-label={t('mdx.gutter.menuTitle')}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        {...(pinned ? {} : handleProps)}
        // On a phone the handle belongs to the block being edited: taking the focus away would close both.
        onMouseDown={mobile ? (e) => e.preventDefault() : undefined}
        onClick={(e) => {
          e.stopPropagation()
          toggleMenu()
        }}
        className={`${gutterButton} max-md:h-11 max-md:w-9 max-md:-translate-y-2 ${pinned ? '' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>

      {menu &&
        createPortal(
          <div
            role="menu"
            data-md-block-menu=""
            data-testid="md-block-menu"
            aria-label={t('mdx.gutter.menuTitle')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => e.stopPropagation()}
            style={{ top: menu.top, left: menu.left, width: MENU_WIDTH }}
            className="weft-popover fixed z-[var(--z-popover)] max-h-[min(480px,calc(100dvh-24px))] overflow-y-auto rounded-[var(--radius-card)] p-1.5"
          >
            {mobile && (
              <button type="button" role="menuitem" data-testid={`md-block-insert-${index}`}
                onClick={() => run({ type: 'insert' })} className={itemClass}>
                <Plus size={16} />
                {t('mdx.gutter.insert')}
              </button>
            )}
            {!pinned && (
              <>
                <div className="px-2 pt-1 pb-0.5 text-[12px] leading-5 text-[var(--ink-3)]">
                  {t('mdx.gutter.turnInto')}
                </div>
                {TURN_INTO.map(({ kind, label, m20Label, icon: Icon }) => (
                  <button
                    key={kind}
                    type="button"
                    role="menuitem"
                    data-testid={`md-block-turn-${kind}`}
                    onClick={() => run({ type: 'convert', kind })}
                    className={itemClass}
                  >
                    <Icon size={16} />
                    <span className="truncate">{m20Label ? mt(m20Label) : t(label!)}</span>
                  </button>
                ))}
                <div className="my-1 border-t border-[var(--line)]" />
                <button
                  type="button"
                  role="menuitem"
                  data-testid="md-block-move-up"
                  disabled={!canMoveUp}
                  onClick={() => run({ type: 'move', delta: -1 })}
                  className={itemClass}
                >
                  <ArrowUp size={16} />
                  <span>{t('mdx.gutter.moveUp')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="md-block-move-down"
                  disabled={!canMoveDown}
                  onClick={() => run({ type: 'move', delta: 1 })}
                  className={itemClass}
                >
                  <ArrowDown size={16} />
                  <span>{t('mdx.gutter.moveDown')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="md-block-copy"
                  onClick={() => run({ type: 'copy' })}
                  className={itemClass}
                >
                  <Clipboard size={16} />
                  <span>{t('common.copy')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="md-block-duplicate"
                  onClick={() => run({ type: 'duplicate' })}
                  className={itemClass}
                >
                  <Copy size={16} />
                  <span>{t('mdx.gutter.duplicate')}</span>
                </button>
              </>
            )}
            <button
              type="button"
              role="menuitem"
              data-testid="md-block-delete"
              onClick={() => run({ type: 'delete' })}
              className={`${itemClass} hover:!text-[var(--danger)]`}
            >
              <Trash2 size={16} />
              <span>{t('mdx.gutter.delete')}</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  )
}
