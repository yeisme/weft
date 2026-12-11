import type { HTMLAttributes } from 'react'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import type { AssetPreviewMeta } from './AssetRefChip'
import { LiveBlockGutter, type BlockAction } from './LiveBlockGutter'
import type { SourceBlock } from './liveMarkdownBlocks'
import { caretFromClick, hitsInteractive, type SessionCaret } from './liveSession'
import type { NonAssetEntityKind } from './markdownTokens'
import type { TocHeading } from './MarkdownTocBlock'
import { WeftMarkdown } from './WeftMarkdown'

export interface OpenOptions {
  caret?: SessionCaret
  /** Open the Nth link's editor right away. */
  linkIndex?: number
}

export interface LiveRenderedBlockProps {
  block: SourceBlock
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
 * One rendered block of the Live editor. Clicking its prose opens the rich editor with the caret
 * under the pointer; clicking something *interactive inside it* — a link, an asset / entity / tag /
 * wikilink chip, a task checkbox, a toggle — runs that control's own action and leaves the block
 * alone. ⌘/Ctrl+Click on a link edits it instead of following it.
 */
export function LiveRenderedBlock({
  block,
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
  assetTitleMap,
  assetMetaMap,
  onAssetClick,
  onEntityClick,
  onTagClick,
  onVariableClick,
}: LiveRenderedBlockProps) {
  const { mbt } = useMdBuildT()
  return (
    <div
      data-testid={`live-md-block-${block.index}`}
      data-dragging={dragging ? 'true' : undefined}
      role={readOnly ? undefined : 'button'}
      tabIndex={readOnly ? undefined : 0}
      title={readOnly ? undefined : mbt('live.clickToEdit')}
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
      className={`group/blk relative -mx-2.5 rounded-[10px] px-2.5 py-0.5 transition-[background-color,opacity] duration-[var(--dur-drawer)] ease-[var(--ease-spring)] ${
        readOnly ? '' : 'hover:bg-[var(--bg-hover)]/70 cursor-text'
      } ${dragging ? 'opacity-40' : ''} ${dimmed ? 'opacity-35' : ''}`}
    >
      {!readOnly && (
        <LiveBlockGutter
          index={block.index}
          pinned={pinned}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          onAction={onAction}
          handleProps={handleProps}
        />
      )}
      {drop && (
        <span
          data-testid="md-drop-indicator"
          className={`pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-[var(--signal)] ${drop.after ? '-bottom-px' : '-top-px'}`}
        />
      )}
      <WeftMarkdown
        content={block.raw}
        lineOffset={block.startLine}
        showToolbar={false}
        hideMeta
        testId={`live-md-rendered-${block.index}`}
        documentHeadings={documentHeadings}
        assetTitleMap={assetTitleMap}
        assetMetaMap={assetMetaMap}
        onAssetClick={onAssetClick}
        onEntityClick={onEntityClick}
        onTagClick={onTagClick}
        onVariableClick={onVariableClick}
        onToggleTask={readOnly ? undefined : onToggleTask}
      />
    </div>
  )
}
