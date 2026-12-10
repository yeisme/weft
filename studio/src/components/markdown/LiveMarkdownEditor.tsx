import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import type { AssetPreviewMeta } from './AssetRefChip'
import { LiveBlockGutter, useBlockReorder, type BlockAction } from './LiveBlockGutter'
import {
  appendSourceBlock,
  convertSourceBlock,
  deleteSourceBlock,
  duplicateSourceBlock,
  insertSourceBlockAfter,
  isFrontmatterSourceBlock,
  moveSourceBlock,
  purgeMarkdownUndo,
  registerMarkdownUndo,
  replaceSourceBlock,
  splitMarkdownIntoSourceBlocks,
} from './liveMarkdownBlocks'
import { toggleMarkdownTaskAtLine } from './markdownBlocks'
import type { NonAssetEntityKind } from './markdownTokens'
import { MarkdownEditorOverlays } from './MarkdownSlashMenu'
import { WeftMarkdown } from './WeftMarkdown'

export interface LiveMarkdownEditorProps {
  value: string
  onChange: (nextValue: string) => void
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
  className?: string
  testId?: string
}

interface EditingSession {
  /** `block` edits block `anchor`; `new` inserts below block `anchor` (null appends at the end). */
  kind: 'block' | 'new'
  anchor: number | null
  baseDoc: string
  draft: string
  syncedValue: string
}

function autoResizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.max(el.scrollHeight, 36)}px`
}

export function LiveMarkdownEditor({
  value,
  onChange,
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
  className = '',
  testId = 'live-markdown-editor',
}: LiveMarkdownEditorProps) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const activeTextareaRef = useRef<HTMLTextAreaElement>(null)
  const overlayOpenRef = useRef(false)
  const onChangeRef = useRef(onChange)
  const opSeqRef = useRef(0)
  const instanceId = useId()
  const undoKey = ownerUndoKey ?? `md-${instanceId}`
  const [editingSession, setEditingSession] = useState<EditingSession | null>(null)

  useEffect(() => {
    onChangeRef.current = onChange
  })

  useEffect(() => (ownerUndoKey ? undefined : () => purgeMarkdownUndo(undoKey)), [ownerUndoKey, undoKey])

  const activeSession =
    !readOnly && editingSession && editingSession.syncedValue === value ? editingSession : null
  const viewDoc = activeSession ? activeSession.baseDoc : value
  const blocks = useMemo(() => splitMarkdownIntoSourceBlocks(viewDoc), [viewDoc])
  const frontmatterPinned = useMemo(() => isFrontmatterSourceBlock(viewDoc, 0), [viewDoc])

  const focusKey = activeSession ? `${activeSession.kind}-${activeSession.anchor ?? 'end'}` : null

  useEffect(() => {
    if (!focusKey) return
    const el = activeTextareaRef.current
    if (!el) return
    el.focus()
    autoResizeTextarea(el)
    const len = el.value.length
    el.setSelectionRange(len, len)
  }, [focusKey])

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

  const openBlockAt = useCallback(
    (index: number) => {
      const target = readOnly ? undefined : splitMarkdownIntoSourceBlocks(value)[index]
      if (!target) return
      setEditingSession({ kind: 'block', anchor: index, baseDoc: value, draft: target.raw, syncedValue: value })
    },
    [readOnly, value],
  )

  const openNewBlock = useCallback(
    (afterIndex: number | null = null) => {
      if (readOnly) return
      setEditingSession({ kind: 'new', anchor: afterIndex, baseDoc: value, draft: '', syncedValue: value })
    },
    [readOnly, value],
  )

  const finishEditing = useCallback(() => {
    overlayOpenRef.current = false
    setEditingSession(null)
  }, [])
  const trackOverlay = useCallback((open: boolean) => {
    overlayOpenRef.current = open
  }, [])

  const handleDraftChange = useCallback(
    (nextDraft: string) => {
      if (!activeSession) return
      const { kind, anchor, baseDoc } = activeSession
      const nextDoc =
        kind === 'block'
          ? replaceSourceBlock(baseDoc, blocks[anchor ?? 0], nextDraft)
          : anchor === null
            ? appendSourceBlock(baseDoc, nextDraft)
            : insertSourceBlockAfter(baseDoc, anchor, nextDraft)

      setEditingSession({ ...activeSession, draft: nextDraft, syncedValue: nextDoc })
      commitDoc(
        nextDoc,
        kind === 'block' ? t('mdx.undo.edit', { n: (anchor ?? 0) + 1 }) : t('mdx.undo.insert'),
        `${kind}-${anchor ?? 'end'}`,
      )
      requestAnimationFrame(() => autoResizeTextarea(activeTextareaRef.current))
    },
    [activeSession, blocks, commitDoc, t],
  )

  const handleToggleTask = useCallback(
    (lineIndex: number, nextChecked: boolean) => {
      setEditingSession(null)
      commitDoc(
        toggleMarkdownTaskAtLine(value, lineIndex, nextChecked),
        t('mdx.undo.toggleTask'),
        `task-${lineIndex}`,
      )
    },
    [commitDoc, t, value],
  )

  const moveBlock = useCallback(
    (from: number, to: number) =>
      commitDoc(moveSourceBlock(value, from, to), t('mdx.undo.move'), nextOp()),
    [commitDoc, t, value],
  )
  const reorder = useBlockReorder(moveBlock)

  const runBlockAction = (index: number, action: BlockAction) => {
    if (readOnly) return
    setEditingSession(null)
    if (action.type === 'insert') return openNewBlock(index)
    if (action.type === 'move') return moveBlock(index, index + action.delta)
    if (action.type === 'convert') {
      return commitDoc(convertSourceBlock(value, index, action.kind), t('mdx.undo.convert'), nextOp())
    }
    if (action.type === 'duplicate') {
      return commitDoc(duplicateSourceBlock(value, index), t('mdx.undo.duplicate'), nextOp())
    }
    return commitDoc(deleteSourceBlock(value, index), t('mdx.undo.delete'), nextOp())
  }

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (overlayOpenRef.current || !activeSession) return
    if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
      e.preventDefault()
      finishEditing()
      return
    }
    const el = e.currentTarget
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0
    const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length
    if (e.key === 'ArrowUp' && atStart) {
      const prevIdx =
        activeSession.kind === 'new' ? (activeSession.anchor ?? blocks.length - 1) : (activeSession.anchor ?? 0) - 1
      if (prevIdx >= 0) {
        e.preventDefault()
        openBlockAt(prevIdx)
      }
    } else if (e.key === 'ArrowDown' && atEnd && activeSession.kind === 'block') {
      const nextIdx = (activeSession.anchor ?? 0) + 1
      if (nextIdx < blocks.length) {
        e.preventDefault()
        openBlockAt(nextIdx)
      }
    }
  }

  const renderFocusedEditor = (draft: string, testSuffix: string) => (
    <div
      data-testid={`live-md-active-${testSuffix}`}
      className="my-1.5 rounded-[11px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 shadow-xs transition-all"
    >
      <textarea
        ref={activeTextareaRef}
        data-testid="live-md-block-textarea"
        aria-label={mbt('live.blockEditAria')}
        rows={Math.max(1, draft.split('\n').length)}
        value={draft}
        placeholder={placeholder || mbt('live.emptyHint')}
        onChange={(e) => handleDraftChange(e.target.value)}
        onKeyDown={handleTextareaKeyDown}
        onBlur={() => {
          if (!overlayOpenRef.current) finishEditing()
        }}
        className="w-full resize-none overflow-hidden bg-transparent font-mono text-[13px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
      />
      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-1.5 text-[10px] text-[var(--ink-3)]">
        <span className="truncate">{mbt('live.editingHint')}</span>
        <button
          type="button"
          data-testid="live-md-done-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={finishEditing}
          className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
        >
          <Check className="h-2.5 w-2.5" />
          <span>{mbt('live.doneEditing')}</span>
        </button>
      </div>
      <MarkdownEditorOverlays
        textareaRef={activeTextareaRef}
        value={draft}
        onChange={handleDraftChange}
        projectAssets={projectAssets}
        disabled={readOnly}
        onOverlayChange={trackOverlay}
      />
    </div>
  )

  return (
    <div
      data-testid={testId}
      className={`min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] ${className}`}
    >
      <div className="mx-auto w-full max-w-[820px] pt-5 pr-6 pb-28 pl-14">
        {blocks.length === 0 && !activeSession && (
          <button
            type="button"
            disabled={readOnly}
            data-testid="live-md-empty-prompt"
            onClick={() => openNewBlock()}
            className="w-full rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--bg-canvas)]/60 px-4 py-8 text-left text-xs leading-relaxed text-[var(--ink-3)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink-2)] disabled:cursor-default cursor-text"
          >
            {placeholder || mbt('live.emptyHint')}
          </button>
        )}

        <div className="space-y-0.5">
          {blocks.map((blk) => {
            const isEditingThis =
              activeSession?.kind === 'block' && activeSession.anchor === blk.index
            const drop = reorder.dropAt?.index === blk.index ? reorder.dropAt : null
            const pinned = frontmatterPinned && blk.index === 0
            return (
              <Fragment key={`blk-${blk.index}`}>
                {isEditingThis ? (
                  <div>{renderFocusedEditor(activeSession.draft, String(blk.index))}</div>
                ) : (
                  <div
                    data-testid={`live-md-block-${blk.index}`}
                    data-dragging={reorder.dragFrom === blk.index ? 'true' : undefined}
                    role={readOnly ? undefined : 'button'}
                    tabIndex={readOnly ? undefined : 0}
                    title={readOnly ? undefined : mbt('live.clickToEdit')}
                    onClick={() => openBlockAt(blk.index)}
                    onKeyDown={(e) => {
                      if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault()
                        openBlockAt(blk.index)
                      }
                    }}
                    {...(readOnly ? {} : reorder.targetProps(blk.index))}
                    className={`group/blk relative -mx-2.5 rounded-[10px] px-2.5 py-0.5 transition-colors ${
                      readOnly ? '' : 'hover:bg-[var(--bg-hover)]/70 cursor-text'
                    } ${reorder.dragFrom === blk.index ? 'opacity-40' : ''}`}
                  >
                    {!readOnly && (
                      <LiveBlockGutter
                        index={blk.index}
                        pinned={pinned}
                        canMoveUp={blk.index > (frontmatterPinned ? 1 : 0)}
                        canMoveDown={blk.index < blocks.length - 1}
                        onAction={(action) => runBlockAction(blk.index, action)}
                        handleProps={reorder.handleProps(blk.index)}
                      />
                    )}
                    {drop && (
                      <span
                        data-testid="md-drop-indicator"
                        className={`pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-[var(--signal)] ${
                          drop.after ? '-bottom-px' : '-top-px'
                        }`}
                      />
                    )}
                    <WeftMarkdown
                      content={blk.raw}
                      lineOffset={blk.startLine}
                      showToolbar={false}
                      hideMeta
                      testId={`live-md-rendered-${blk.index}`}
                      assetTitleMap={assetTitleMap}
                      assetMetaMap={assetMetaMap}
                      onAssetClick={onAssetClick}
                      onEntityClick={onEntityClick}
                      onTagClick={onTagClick}
                      onVariableClick={onVariableClick}
                      onToggleTask={readOnly ? undefined : handleToggleTask}
                    />
                  </div>
                )}
                {activeSession?.kind === 'new' &&
                  activeSession.anchor === blk.index &&
                  renderFocusedEditor(activeSession.draft, 'new')}
              </Fragment>
            )
          })}
        </div>

        {activeSession?.kind === 'new' &&
          activeSession.anchor === null &&
          renderFocusedEditor(activeSession.draft, 'new')}

        {!readOnly && activeSession?.kind !== 'new' && (
          <button
            type="button"
            data-testid="live-md-add-block"
            onClick={() => openNewBlock()}
            className="mt-4 flex w-full items-center gap-1.5 rounded-[10px] border border-dashed border-transparent px-2.5 py-2 text-xs text-[var(--ink-3)] transition-colors hover:border-[var(--line)] hover:bg-[var(--bg-canvas)]/70 hover:text-[var(--ink-2)] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{mbt('live.addBlock')}</span>
          </button>
        )}
      </div>
    </div>
  )
}
