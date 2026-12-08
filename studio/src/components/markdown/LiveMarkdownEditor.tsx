import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import type { AssetPreviewMeta } from './AssetRefChip'
import {
  appendSourceBlock,
  replaceSourceBlock,
  splitMarkdownIntoSourceBlocks,
  type SourceBlock,
} from './liveMarkdownBlocks'
import { toggleMarkdownTaskAtLine } from './markdownBlocks'
import type { NonAssetEntityKind } from './markdownTokens'
import { MarkdownMentionPopover } from './MarkdownMentionPopover'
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
  className?: string
  testId?: string
}

type EditingSession =
  | {
      kind: 'block'
      blockIndex: number
      block: SourceBlock
      baseDoc: string
      draft: string
      syncedValue: string
    }
  | {
      kind: 'new'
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
  className = '',
  testId = 'live-markdown-editor',
}: LiveMarkdownEditorProps) {
  const { mbt } = useMdBuildT()
  const activeTextareaRef = useRef<HTMLTextAreaElement>(null)
  const mentionOpenRef = useRef(false)
  const [editingSession, setEditingSession] = useState<EditingSession | null>(null)

  const activeSession =
    !readOnly && editingSession && editingSession.syncedValue === value ? editingSession : null

  const blocks = useMemo(
    () => splitMarkdownIntoSourceBlocks(activeSession ? activeSession.baseDoc : value),
    [activeSession, value],
  )

  const focusKey = activeSession
    ? activeSession.kind === 'new'
      ? 'new'
      : `blk-${activeSession.blockIndex}`
    : null

  useEffect(() => {
    if (!focusKey) return
    const el = activeTextareaRef.current
    if (!el) return
    el.focus()
    autoResizeTextarea(el)
    const len = el.value.length
    el.setSelectionRange(len, len)
  }, [focusKey])

  const openBlockForEdit = useCallback(
    (blk: SourceBlock) => {
      if (readOnly) return
      const freshBlocks = splitMarkdownIntoSourceBlocks(value)
      const target = freshBlocks[blk.index] ?? blk
      setEditingSession({
        kind: 'block',
        blockIndex: target.index,
        block: target,
        baseDoc: value,
        draft: target.raw,
        syncedValue: value,
      })
    },
    [readOnly, value],
  )

  const openNewBlock = useCallback(() => {
    if (readOnly) return
    setEditingSession({
      kind: 'new',
      baseDoc: value,
      draft: '',
      syncedValue: value,
    })
  }, [readOnly, value])

  const finishEditing = useCallback(() => {
    mentionOpenRef.current = false
    setEditingSession(null)
  }, [])

  const handleDraftChange = useCallback(
    (nextDraft: string) => {
      if (!activeSession) return
      const nextDoc =
        activeSession.kind === 'block'
          ? replaceSourceBlock(activeSession.baseDoc, activeSession.block, nextDraft)
          : appendSourceBlock(activeSession.baseDoc, nextDraft)

      setEditingSession({
        ...activeSession,
        draft: nextDraft,
        syncedValue: nextDoc,
      })
      onChange(nextDoc)
      requestAnimationFrame(() => autoResizeTextarea(activeTextareaRef.current))
    },
    [activeSession, onChange],
  )

  const handleToggleTask = useCallback(
    (lineIndex: number, nextChecked: boolean) => {
      if (readOnly) return
      setEditingSession(null)
      onChange(toggleMarkdownTaskAtLine(value, lineIndex, nextChecked))
    },
    [onChange, readOnly, value],
  )

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOpenRef.current) return

    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      finishEditing()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      finishEditing()
      return
    }
    const el = e.currentTarget
    if (
      e.key === 'ArrowUp' &&
      el.selectionStart === 0 &&
      el.selectionEnd === 0 &&
      activeSession
    ) {
      const prevIdx =
        activeSession.kind === 'new' ? blocks.length - 1 : activeSession.blockIndex - 1
      if (prevIdx >= 0) {
        e.preventDefault()
        const fresh = splitMarkdownIntoSourceBlocks(value)
        if (fresh[prevIdx]) {
          setEditingSession({
            kind: 'block',
            blockIndex: prevIdx,
            block: fresh[prevIdx],
            baseDoc: value,
            draft: fresh[prevIdx].raw,
            syncedValue: value,
          })
        }
      }
      return
    }
    if (
      e.key === 'ArrowDown' &&
      el.selectionStart === el.value.length &&
      el.selectionEnd === el.value.length &&
      activeSession?.kind === 'block'
    ) {
      const nextIdx = activeSession.blockIndex + 1
      const fresh = splitMarkdownIntoSourceBlocks(value)
      if (nextIdx < fresh.length) {
        e.preventDefault()
        setEditingSession({
          kind: 'block',
          blockIndex: nextIdx,
          block: fresh[nextIdx],
          baseDoc: value,
          draft: fresh[nextIdx].raw,
          syncedValue: value,
        })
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
          if (!mentionOpenRef.current) finishEditing()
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
      <MarkdownMentionPopover
        textareaRef={activeTextareaRef}
        value={draft}
        onChange={handleDraftChange}
        projectAssets={projectAssets}
        disabled={readOnly}
        onOpenChange={(open) => {
          mentionOpenRef.current = open
        }}
      />
    </div>
  )

  return (
    <div
      data-testid={testId}
      className={`min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] ${className}`}
    >
      <div className="mx-auto w-full max-w-[820px] px-6 pt-5 pb-28">
        {blocks.length === 0 && !activeSession && (
          <button
            type="button"
            disabled={readOnly}
            data-testid="live-md-empty-prompt"
            onClick={openNewBlock}
            className="w-full rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--bg-canvas)]/60 px-4 py-8 text-left text-xs leading-relaxed text-[var(--ink-3)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink-2)] disabled:cursor-default cursor-text"
          >
            {placeholder || mbt('live.emptyHint')}
          </button>
        )}

        <div className="space-y-0.5">
          {blocks.map((blk) => {
            const isEditingThis =
              activeSession?.kind === 'block' && activeSession.blockIndex === blk.index
            if (isEditingThis) {
              return <div key={`edit-${blk.index}`}>{renderFocusedEditor(activeSession.draft, String(blk.index))}</div>
            }
            return (
              <div
                key={`view-${blk.index}-${blk.startLine}`}
                data-testid={`live-md-block-${blk.index}`}
                role={readOnly ? undefined : 'button'}
                tabIndex={readOnly ? undefined : 0}
                title={readOnly ? undefined : mbt('live.clickToEdit')}
                onClick={() => openBlockForEdit(blk)}
                onKeyDown={(e) => {
                  if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    openBlockForEdit(blk)
                  }
                }}
                className={`-mx-2.5 rounded-[10px] px-2.5 py-0.5 transition-colors ${
                  readOnly ? '' : 'hover:bg-[var(--bg-hover)]/70 cursor-text'
                }`}
              >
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
            )
          })}
        </div>

        {activeSession?.kind === 'new' && renderFocusedEditor(activeSession.draft, 'new')}

        {!readOnly && activeSession?.kind !== 'new' && (
          <button
            type="button"
            data-testid="live-md-add-block"
            onClick={openNewBlock}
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
