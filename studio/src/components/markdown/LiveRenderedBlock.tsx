import { useState, type HTMLAttributes } from 'react'
import { Check, Clipboard, Copy, Heading1, Pencil, Trash2 } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Slot } from '../page/Slots'
import { Tooltip } from '../ui/Tooltip'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import type { AssetPreviewMeta } from './AssetRefChip'
import { LiveBlockGutter, type BlockAction } from './LiveBlockGutter'
import {
  blockRowSpacingClass,
  classifyLiveBlock,
  gutterTopOffsetClass,
  isCardStyleBlock,
} from './liveBlockLayout'
import type { SourceBlock } from './liveMarkdownBlocks'
import { caretFromClick, hitsInteractive, type SessionCaret } from './liveSession'
import type { NonAssetEntityKind } from './markdownTokens'
import type { FootnoteItem } from './MarkdownFootnotesBlock'
import type { TocHeading } from './MarkdownTocBlock'
import { WeftMarkdown } from './WeftMarkdown'

export interface OpenOptions {
  caret?: SessionCaret
  /** Open the Nth link's editor right away. */
  linkIndex?: number
}

export interface LiveRenderedBlockProps {
  block: SourceBlock
  isFirstVisible?: boolean
  readOnly: boolean
  pinned: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  dragging: boolean
  dimmed: boolean
  drop: { after: boolean } | null
  targetProps: HTMLAttributes<HTMLElement>
  handleProps: HTMLAttributes<HTMLButtonElement>
  onAction: (action: BlockAction) => void
  onOpen: (options?: OpenOptions) => void
  onToggleTask?: (lineIndex: number, nextChecked: boolean) => void
  documentHeadings?: TocHeading[]
  footnoteDefinitions?: Record<string, string>
  onUpdateFootnote?: (block: SourceBlock, index: number, next: FootnoteItem) => void
  onAddFootnote?: (block: SourceBlock, next: FootnoteItem) => void
  onDeleteFootnote?: (block: SourceBlock, index: number) => void
  assetTitleMap?: Record<string, string>
  assetMetaMap?: Record<string, AssetPreviewMeta>
  onAssetClick?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
  onTagClick?: (tag: string) => void
  onVariableClick?: (varName: string) => void
}

/** True while the reader is selecting text inside `block` (a drag-select must not open the editor). */
function selectingInside(block: HTMLElement): boolean {
  const sel = window.getSelection()
  return Boolean(sel && !sel.isCollapsed && sel.toString().trim() && block.contains(sel.anchorNode))
}

/**
 * One rendered block of the Live editor. Uses a block-relative `flex items-start` gutter column so
 * `+` and `⋮⋮` always align with the block's own first line. Clicking prose opens the rich editor
 * with the caret under the pointer; a block that is a thing of its own brings four small buttons with the pointer.
 */
export function LiveRenderedBlock({
  block,
  isFirstVisible = false,
  readOnly,
  pinned,
  canMoveUp,
  canMoveDown,
  dragging,
  dimmed,
  drop,
  targetProps,
  handleProps,
  onAction,
  onOpen,
  onToggleTask,
  documentHeadings,
  footnoteDefinitions,
  onUpdateFootnote,
  onAddFootnote,
  onDeleteFootnote,
  assetTitleMap,
  assetMetaMap,
  onAssetClick,
  onEntityClick,
  onTagClick,
  onVariableClick,
}: LiveRenderedBlockProps) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const [copied, setCopied] = useState(false)
  const blockKind = classifyLiveBlock(block.raw)
  const cardBlock = isCardStyleBlock(blockKind)
  const rowSpacing = blockRowSpacingClass(blockKind, isFirstVisible)
  const gutterOffset = gutterTopOffsetClass(blockKind)

  const handleQuickCopy = () => {
    onAction({ type: 'copy' })
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div
      data-testid={`live-md-block-${block.index}`}
      data-block-kind={blockKind}
      data-dragging={dragging ? 'true' : undefined}
      role={readOnly ? undefined : 'group'}
      tabIndex={readOnly ? undefined : 0}
      aria-label={readOnly ? undefined : mbt('live.clickToEdit')}
      onClickCapture={(e) => {
        if (readOnly || !(e.metaKey || e.ctrlKey)) return
        const anchor = (e.target as Element).closest?.('a')
        if (!anchor || !e.currentTarget.contains(anchor)) return
        e.preventDefault()
        e.stopPropagation()
        onOpen({ caret: 'end', linkIndex: Array.from(e.currentTarget.querySelectorAll('a')).indexOf(anchor) })
      }}
      onClick={(e) => {
        if (readOnly || hitsInteractive(e.target, e.currentTarget) || selectingInside(e.currentTarget)) return
        onOpen({ caret: caretFromClick(e.currentTarget, e.clientX, e.clientY, block.raw) ?? 'end' })
      }}
      onKeyDown={(e) => {
        // Only the block itself: Enter / Space on a focused chip or link must activate THAT control.
        if (!readOnly && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          onOpen({ caret: 'end' })
        }
      }}
      {...(readOnly ? {} : targetProps)}
      className={`group/blk relative flex items-start ${rowSpacing} transition-opacity duration-[var(--dur-drawer)] ease-[var(--ease-spring)] ${
        dragging ? 'opacity-40' : ''
      } ${dimmed ? 'opacity-35' : ''}`}
    >
      {!readOnly && (
        <LiveBlockGutter
          index={block.index}
          pinned={pinned}
          offsetClass={gutterOffset}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          onAction={onAction}
          handleProps={handleProps}
        />
      )}
      {drop && (
        <span
          data-testid="md-drop-indicator"
          className={`pointer-events-none absolute right-0 h-0.5 rounded-full bg-[var(--signal)] ${
            readOnly ? 'left-0' : 'left-11'
          } ${drop.after ? '-bottom-px' : '-top-px'}`}
        />
      )}
      <div
        className={`relative min-w-0 flex-1 rounded-[8px] px-2.5 py-0.5 transition-colors duration-[var(--dur-micro)] ${readOnly ? '' : cardBlock ? 'cursor-text' : 'hover:bg-[var(--bg-hover)]/45 cursor-text'}`}
      >
        {!readOnly && !pinned && cardBlock && (
          <div data-testid={`live-block-card-actions-${block.index}`} onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()} className="weft-block-tools">
            <button type="button" data-testid={`live-card-edit-${block.index}`} data-size="sm" title={t('common.edit')} aria-label={t('common.edit')} onClick={() => onOpen({ caret: 'end' })} className="weft-icon-btn">
              <Pencil size={13} />
            </button>
            <button type="button" data-testid={`live-card-copy-${block.index}`} data-size="sm" title={t('common.copy')} aria-label={t('common.copy')} onClick={handleQuickCopy} className="weft-icon-btn">
              {copied ? <Check size={13} className="text-[var(--ok)]" /> : <Clipboard size={13} />}
            </button>
            <button type="button" data-testid={`live-card-duplicate-${block.index}`} data-size="sm" title={t('mdx.gutter.duplicate')} aria-label={t('mdx.gutter.duplicate')} onClick={() => onAction({ type: 'duplicate' })} className="weft-icon-btn">
              <Copy size={13} />
            </button>
            <button type="button" data-testid={`live-card-delete-${block.index}`} data-size="sm" data-danger="" title={t('mdx.gutter.delete')} aria-label={t('mdx.gutter.delete')} onClick={() => onAction({ type: 'delete' })} className="weft-icon-btn">
              <Trash2 size={13} />
            </button>
          </div>
        )}
        <WeftMarkdown
          content={block.raw}
          lineOffset={block.startLine}
          showToolbar={false}
          hideMeta
          testId={`live-md-rendered-${block.index}`}
          documentHeadings={documentHeadings}
          footnoteDefinitions={footnoteDefinitions}
          footnotesEditable={!readOnly && Boolean(onUpdateFootnote)}
          onUpdateFootnote={onUpdateFootnote ? (idx, next) => onUpdateFootnote(block, idx, next) : undefined}
          onAddFootnote={onAddFootnote ? (next) => onAddFootnote(block, next) : undefined}
          onDeleteFootnote={onDeleteFootnote ? (idx) => onDeleteFootnote(block, idx) : undefined}
          assetTitleMap={assetTitleMap}
          assetMetaMap={assetMetaMap}
          onAssetClick={onAssetClick}
          onEntityClick={onEntityClick}
          onTagClick={onTagClick}
          onVariableClick={onVariableClick}
          onToggleTask={readOnly ? undefined : onToggleTask}
        />
      </div>
    </div>
  )
}

/** A matching H1 stays addressable from the outline and editable beside the title. */
export function FoldedPageHeading({ id, pageTitle, index, readOnly, onEdit }: {
  id?: string
  pageTitle: string
  index: number
  readOnly: boolean
  onEdit: () => void
}) {
  const { locale } = useI18n()
  const editHeading = locale === 'zh-CN' ? '编辑正文标题' : 'Edit the heading in the text'
  return (
    <Slot name="document-heading">
      <h1 id={id} data-page-heading="" aria-label={pageTitle} className={readOnly ? 'sr-only' : 'weft-doc-heading'}>
        {readOnly ? pageTitle : (
          <Tooltip label={editHeading}>
            <button type="button" data-testid={`live-md-block-${index}`} className="weft-icon-btn max-md:min-h-11 max-md:min-w-11"
              aria-label={editHeading} onClick={onEdit}>
              <Heading1 size={16} aria-hidden="true" />
              <span className="sr-only" data-testid={`live-md-rendered-${index}`}>{pageTitle}</span>
            </button>
          </Tooltip>
        )}
      </h1>
    </Slot>
  )
}
