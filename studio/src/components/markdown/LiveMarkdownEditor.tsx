import { Fragment, useCallback, useEffect, useId, useMemo, useRef } from 'react'
import { Plus } from 'lucide-react'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { useUIStore } from '../../state/ui'
import type { AssetPreviewMeta } from './AssetRefChip'
import { LiveActiveBlockRow, LiveBlockEditor } from './LiveBlockEditor'
import { useBlockReorder, type BlockAction } from './LiveBlockGutter'
import { resolveLiveDocHeadings } from './liveBlockLayout'
import { LiveRenderedBlock } from './LiveRenderedBlock'
import { LiveRichBlock } from './LiveRichBlock'
import {
  addFootnoteToBlock,
  convertSourceBlock,
  deleteFootnoteFromBlock,
  deleteSourceBlock,
  duplicateSourceBlock,
  extractFootnoteDefinitions,
  moveSourceBlock,
  purgeMarkdownUndo,
  registerMarkdownUndo,
  replaceSourceBlock,
  updateFootnoteInBlock,
  type FootnoteDefinitionItem,
  type SourceBlock,
} from './liveMarkdownBlocks'
import { sessionDoc, type EditingSession } from './liveSession'
import { toggleMarkdownTaskAtLine } from './markdownBlocks'
import type { NonAssetEntityKind } from './markdownTokens'
import { isRichDraft } from './richBlockModel'
import { useLiveBlockSession } from './useLiveBlockSession'

export interface LiveMarkdownEditorProps {
  value: string
  onChange: (nextValue: string) => void
  /** Fired right after a task checkbox toggles so hosts can persist without waiting for debounce. */
  onTaskToggled?: (nextValue: string) => void
  readOnly?: boolean
  placeholder?: string
  projectAssets?: ProjectAssetLinkDTO[]
  assetTitleMap?: Record<string, string>
  assetMetaMap?: Record<string, AssetPreviewMeta>
  onAssetClick?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
  onTagClick?: (tag: string) => void
  onVariableClick?: (varName: string) => void
  /**
   * Owner key for unified-undo entries (`<undoKey>:<channel>`). When the host passes one it also
   * purges the entries; otherwise the editor namespaces itself and purges on unmount.
   */
  undoKey?: string
  /** #28 paragraph focus: dims every block except the one being edited to 35% opacity. */
  paragraphFocus?: boolean
  /**
   * The host owns the document's leading YAML frontmatter (the `/build` Properties panel), so the
   * editor must not render it again as a raw card. The block stays in the document and keeps its
   * index; it is only not drawn.
   */
  hideFrontmatterBlock?: boolean
  /** Lets the host observe the scrolling root (e.g. for the outline rail). */
  scrollRef?: React.RefObject<HTMLDivElement | null>
  className?: string
  testId?: string
}

interface SurfaceEl extends HTMLElement {
  value: string
  selectionStart: number | null
  selectionEnd: number | null
}

export function LiveMarkdownEditor({
  value,
  onChange,
  onTaskToggled,
  readOnly = false,
  placeholder,
  projectAssets,
  assetTitleMap,
  assetMetaMap,
  onAssetClick,
  onEntityClick,
  onTagClick,
  onVariableClick,
  undoKey: ownerUndoKey,
  paragraphFocus = false,
  hideFrontmatterBlock = false,
  scrollRef: externalScrollRef,
  className = '',
  testId = 'live-markdown-editor',
}: LiveMarkdownEditorProps) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const pushToast = useUIStore((s) => s.pushToast)
  const activeTextareaRef = useRef<HTMLTextAreaElement>(null)
  const richSurfaceRef = useRef<HTMLElement>(null)
  const onChangeRef = useRef(onChange)
  const opSeqRef = useRef(0)
  const instanceId = useId()
  const undoKey = ownerUndoKey ?? `md-${instanceId}`

  useEffect(() => {
    onChangeRef.current = onChange
  })

  useEffect(
    () => (ownerUndoKey ? undefined : () => purgeMarkdownUndo(undoKey)),
    [ownerUndoKey, undoKey],
  )

  /** Applies a document change and records one coalesced `markdown`-scope undo step for it. */
  const commitDoc = useCallback(
    (nextDoc: string, label: string, channel: string) => {
      if (readOnly || nextDoc === value) return
      registerMarkdownUndo({
        label,
        coalesceKey: `${undoKey}:${channel}`,
        prev: value,
        next: nextDoc,
        apply: (doc) => onChangeRef.current(doc),
      })
      onChange(nextDoc)
    },
    [onChange, readOnly, undoKey, value],
  )
  const nextOp = () => `op-${(opSeqRef.current += 1)}`

  const {
    session: activeSession,
    blocks,
    frontmatterPinned,
    hiddenFrontmatter,
    overlayOpenRef,
    openBlockAt,
    openNewBlock,
    closeSession,
    finishEditing,
    finishIfCurrent,
    trackOverlay,
    handleDraftChange,
    handleSplit,
    toggleSurface,
    navigate,
  } = useLiveBlockSession({
    value,
    readOnly,
    hideFrontmatterBlock,
    commitDoc,
    nextOp,
    labels: { edit: (n) => t('mdx.undo.edit', { n }), insert: t('mdx.undo.insert'), split: mbt('live.undo.split') },
    richSurfaceRef,
    textareaRef: activeTextareaRef,
  })
  const dimOthers = paragraphFocus && activeSession !== null
  const footnoteDefs = useMemo(() => extractFootnoteDefinitions(value), [value])
  const docHeadings = useMemo(() => resolveLiveDocHeadings(value, blocks), [blocks, value])

  const handleToggleTask = useCallback(
    (lineIndex: number, nextChecked: boolean) => {
      closeSession()
      const nextDoc = toggleMarkdownTaskAtLine(value, lineIndex, nextChecked)
      commitDoc(nextDoc, t('mdx.undo.toggleTask'), `task-${lineIndex}`)
      if (nextDoc !== value) onTaskToggled?.(nextDoc)
    },
    [closeSession, commitDoc, onTaskToggled, t, value],
  )

  const replaceFootnoteBlock = useCallback(
    (block: SourceBlock, nextRaw: string, label: string) => {
      closeSession()
      commitDoc(replaceSourceBlock(value, block, nextRaw), label, nextOp())
    },
    [closeSession, commitDoc, value],
  )
  const handleUpdateFootnote = useCallback(
    (block: SourceBlock, fnIndex: number, next: FootnoteDefinitionItem) =>
      replaceFootnoteBlock(block, updateFootnoteInBlock(block.raw, fnIndex, next), t('mdx.undo.edit', { n: block.index + 1 })),
    [replaceFootnoteBlock, t],
  )
  const handleAddFootnote = useCallback(
    (block: SourceBlock, next: FootnoteDefinitionItem) =>
      replaceFootnoteBlock(block, addFootnoteToBlock(block.raw, next), t('mdx.undo.edit', { n: block.index + 1 })),
    [replaceFootnoteBlock, t],
  )
  const handleDeleteFootnote = useCallback(
    (block: SourceBlock, fnIndex: number) =>
      replaceFootnoteBlock(block, deleteFootnoteFromBlock(block.raw, fnIndex), t('mdx.undo.delete')),
    [replaceFootnoteBlock, t],
  )

  const moveBlock = useCallback(
    (from: number, to: number) => commitDoc(moveSourceBlock(value, from, to), t('mdx.undo.move'), nextOp()),
    [commitDoc, t, value],
  )
  const reorder = useBlockReorder(moveBlock)

  const runBlockAction = (index: number, action: BlockAction) => {
    if (action.type === 'copy') {
      const raw = blocks[index]?.raw
      if (raw) {
        void host.copyText(raw).then(
          () => pushToast({ tone: 'success', title: t('common.copied') }),
          () => pushToast({ tone: 'error', title: t('common.actionFailed') }),
        )
      }
      return
    }
    if (readOnly) return
    closeSession()
    if (action.type === 'insert') return openNewBlock(index)
    if (action.type === 'move') return moveBlock(index, index + action.delta)
    if (action.type === 'convert') return commitDoc(convertSourceBlock(value, index, action.kind), t('mdx.undo.convert'), nextOp())
    if (action.type === 'duplicate') return commitDoc(duplicateSourceBlock(value, index), t('mdx.undo.duplicate'), nextOp())
    return commitDoc(deleteSourceBlock(value, index), t('mdx.undo.delete'), nextOp())
  }

  /** Keys both surfaces share: Escape / ⌘Enter finish, ⌘E switches surface; the source textarea also owns ↑ / ↓ hand-off. */
  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (overlayOpenRef.current || !activeSession) return
    const mod = e.metaKey || e.ctrlKey
    if (e.key === 'Escape' || (mod && e.key === 'Enter')) {
      e.preventDefault()
      finishEditing()
      return
    }
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e') {
      e.preventDefault()
      toggleSurface()
      return
    }
    if (activeSession.surface !== 'source') return
    const el = e.currentTarget as SurfaceEl
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0
    const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length
    if ((e.key === 'ArrowUp' && atStart && navigate('up')) || (e.key === 'ArrowDown' && atEnd && navigate('down'))) {
      e.preventDefault()
    }
  }

  const renderActive = (session: EditingSession, testSuffix: string) => {
    const key = `${session.kind}-${session.anchor ?? 'end'}-${session.nonce}-${session.surface}`
    const onBlur = () => { if (!overlayOpenRef.current) finishIfCurrent(session.nonce) }
    if (session.surface === 'rich') {
      return (
        <LiveRichBlock
          key={key} draft={session.draft} testSuffix={testSuffix} placeholder={placeholder} readOnly={readOnly} projectAssets={projectAssets}
          inline={{ assetTitleMap, assetMetaMap, footnoteDefinitions: footnoteDefs, onAssetClick, onEntityClick, onTagClick, onVariableClick }}
          initialCaret={session.caret} initialLinkIndex={session.linkIndex} surfaceRef={richSurfaceRef}
          onChange={handleDraftChange} onSplit={handleSplit} onNavigate={navigate} onKeyDown={handleEditorKeyDown}
          onBlur={onBlur} onToggleSource={toggleSurface} onOverlayChange={trackOverlay}
          onTaskToggled={onTaskToggled ? (nextBlock) => onTaskToggled(sessionDoc(session, blocks, nextBlock)) : undefined}
        />
      )
    }
    return (
      <LiveBlockEditor
        key={key} draft={session.draft} testSuffix={testSuffix} placeholder={placeholder} readOnly={readOnly}
        projectAssets={projectAssets} textareaRef={activeTextareaRef} onChange={(next) => handleDraftChange(next)}
        onKeyDown={handleEditorKeyDown} onBlur={onBlur} onDone={finishEditing}
        onToggleRich={isRichDraft(session.draft) ? toggleSurface : undefined} onOverlayChange={trackOverlay}
      />
    )
  }

  const visibleBlocks = hiddenFrontmatter ? blocks.slice(1) : blocks
  // A new block anchored before the first visible block (list exit on the very first item).
  const newBeforeFirst = activeSession?.kind === 'new' && (activeSession.anchor === -1 || (hiddenFrontmatter && activeSession.anchor === 0))

  const renderNewRow = (session: EditingSession) => (
    <div className="my-0.5 flex items-start">
      {!readOnly && <span aria-hidden="true" className="w-11 shrink-0" />}
      <div className="min-w-0 flex-1">{renderActive(session, 'new')}</div>
    </div>
  )

  return (
    <div
      ref={externalScrollRef}
      data-testid={testId}
      data-paragraph-focus={dimOthers ? 'true' : undefined}
      className={`weft-doc min-h-0 flex-1 overflow-y-auto scroll-pb-40 bg-[var(--bg-canvas)] ${className}`}
    >
      <div className={`weft-doc-measure mx-auto w-full max-w-[820px] pt-5 pr-6 pb-40 ${readOnly ? 'pl-14' : 'pl-3'}`}>
        {visibleBlocks.length === 0 && !activeSession && (
          <div className={readOnly ? '' : 'pl-11'}>
            <button
              type="button"
              disabled={readOnly}
              data-testid="live-md-empty-prompt"
              onClick={() => openNewBlock()}
              className="w-full rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--bg-surface)]/60 px-4 py-8 text-left text-xs leading-relaxed text-[var(--ink-3)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink-2)] disabled:cursor-default cursor-text"
            >
              {placeholder || mbt('live.emptyHint')}
            </button>
          </div>
        )}

        <div>
          {newBeforeFirst && activeSession && renderNewRow(activeSession)}
          {visibleBlocks.map((blk, visIdx) => {
            const isEditingThis = activeSession?.kind === 'block' && activeSession.anchor === blk.index
            const drop = reorder.dropAt?.index === blk.index ? reorder.dropAt : null
            return (
              <Fragment key={`blk-${blk.index}`}>
                {isEditingThis ? (
                  <LiveActiveBlockRow
                    draft={activeSession.draft}
                    index={blk.index}
                    isFirstVisible={visIdx === 0}
                    readOnly={readOnly}
                    pinned={frontmatterPinned && blk.index === 0}
                    canMoveUp={blk.index > (frontmatterPinned ? 1 : 0)}
                    canMoveDown={blk.index < blocks.length - 1}
                    onAction={(action) => runBlockAction(blk.index, action)}
                    handleProps={reorder.handleProps(blk.index)}
                  >
                    {renderActive(activeSession, String(blk.index))}
                  </LiveActiveBlockRow>
                ) : (
                  <LiveRenderedBlock
                    block={blk}
                    isFirstVisible={visIdx === 0}
                    readOnly={readOnly}
                    pinned={frontmatterPinned && blk.index === 0}
                    canMoveUp={blk.index > (frontmatterPinned ? 1 : 0)}
                    canMoveDown={blk.index < blocks.length - 1}
                    dragging={reorder.dragFrom === blk.index}
                    dimmed={dimOthers && !(isEditingThis || activeSession?.anchor === blk.index)}
                    drop={drop}
                    targetProps={reorder.targetProps(blk.index)}
                    handleProps={reorder.handleProps(blk.index)}
                    onAction={(action) => runBlockAction(blk.index, action)}
                    onOpen={(options) => openBlockAt(blk.index, options)}
                    onToggleTask={handleToggleTask}
                    documentHeadings={docHeadings}
                    footnoteDefinitions={footnoteDefs}
                    onUpdateFootnote={readOnly ? undefined : handleUpdateFootnote}
                    onAddFootnote={readOnly ? undefined : handleAddFootnote}
                    onDeleteFootnote={readOnly ? undefined : handleDeleteFootnote}
                    assetTitleMap={assetTitleMap}
                    assetMetaMap={assetMetaMap}
                    onAssetClick={onAssetClick}
                    onEntityClick={onEntityClick}
                    onTagClick={onTagClick}
                    onVariableClick={onVariableClick}
                  />
                )}
                {activeSession?.kind === 'new' && activeSession.anchor === blk.index && renderNewRow(activeSession)}
              </Fragment>
            )
          })}
        </div>

        {activeSession?.kind === 'new' && activeSession.anchor === null && renderNewRow(activeSession)}

        {!readOnly && activeSession?.kind !== 'new' && (
          <div className="pl-11">
            <button
              type="button"
              data-testid="live-md-add-block"
              onClick={() => openNewBlock()}
              className="mt-4 flex w-full items-center gap-1.5 rounded-[10px] border border-dashed border-transparent px-2.5 py-2 text-xs text-[var(--ink-3)] transition-colors hover:border-[var(--line)] hover:bg-[var(--bg-canvas)]/70 hover:text-[var(--ink-2)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{mbt('live.addBlock')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
