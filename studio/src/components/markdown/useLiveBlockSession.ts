import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { OpenOptions } from './LiveRenderedBlock'
import { isFrontmatterSourceBlock, splitMarkdownIntoSourceBlocks } from './liveMarkdownBlocks'
import { sessionDoc, sessionIndex, surfaceFor, type EditingSession } from './liveSession'
import { isRichDraft } from './richBlockModel'

interface SurfaceEl extends HTMLElement {
  selectionStart: number | null
  selectionEnd: number | null
}

export interface LiveSessionDeps {
  value: string
  readOnly: boolean
  hideFrontmatterBlock: boolean
  /** Applies a document change and records one coalesced undo step for it. */
  commitDoc: (nextDoc: string, label: string, channel: string) => void
  nextOp: () => string
  labels: { edit: (n: number) => string; insert: string; split: string }
  richSurfaceRef: RefObject<HTMLElement | null>
  textareaRef: RefObject<HTMLTextAreaElement | null>
}

function autoResizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.max(el.scrollHeight, 36)}px`
}

/**
 * The Live editor's session state machine: which block is being edited (or inserted), on which
 * surface (rich WYSIWYG or Markdown source), with which draft and caret. One session at a time; it
 * only counts while the document still equals the value it last wrote (`syncedValue`), so an
 * outside change (undo, restore, another editor) silently ends it.
 */
export function useLiveBlockSession({
  value,
  readOnly,
  hideFrontmatterBlock,
  commitDoc,
  nextOp,
  labels,
  richSurfaceRef,
  textareaRef,
}: LiveSessionDeps) {
  const [editingSession, setEditingSession] = useState<EditingSession | null>(null)
  const nonceRef = useRef(0)
  const overlayOpenRef = useRef(false)

  const session = !readOnly && editingSession && editingSession.syncedValue === value ? editingSession : null
  const viewDoc = session ? session.baseDoc : value
  const blocks = useMemo(() => splitMarkdownIntoSourceBlocks(viewDoc), [viewDoc])
  const frontmatterPinned = useMemo(() => isFrontmatterSourceBlock(viewDoc, 0), [viewDoc])
  const hiddenFrontmatter = hideFrontmatterBlock && frontmatterPinned
  const sourceFocusKey = session?.surface === 'source' ? `${session.kind}-${session.anchor ?? 'end'}-${session.nonce}` : null

  // Source surface: focus the textarea and put the caret where the session asked for it.
  useEffect(() => {
    const el = textareaRef.current
    if (!sourceFocusKey || !el || !session) return
    el.focus()
    autoResizeTextarea(el)
    const len = el.value.length
    const c = session.caret
    const start = c === 'start' ? 0 : c === 'end' ? len : Math.min(c.start, len)
    el.setSelectionRange(start, typeof c === 'object' ? Math.min(c.end, len) : start)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mounted source surface
  }, [sourceFocusKey])

  const openBlockAt = useCallback(
    (index: number, options: OpenOptions = {}) => {
      const target = readOnly ? undefined : splitMarkdownIntoSourceBlocks(value)[index]
      if (!target) return
      setEditingSession({
        kind: 'block',
        anchor: index,
        baseDoc: value,
        draft: target.raw,
        syncedValue: value,
        surface: surfaceFor(target.raw),
        caret: options.caret ?? 'end',
        linkIndex: options.linkIndex,
        nonce: (nonceRef.current += 1),
      })
    },
    [readOnly, value],
  )

  const openNewBlock = useCallback(
    (afterIndex: number | null = null) => {
      if (readOnly) return
      setEditingSession({
        kind: 'new',
        anchor: afterIndex,
        baseDoc: value,
        draft: '',
        syncedValue: value,
        surface: 'rich',
        caret: 'start',
        nonce: (nonceRef.current += 1),
      })
    },
    [readOnly, value],
  )

  const closeSession = useCallback(() => setEditingSession(null), [])
  const finishEditing = useCallback(() => {
    overlayOpenRef.current = false
    setEditingSession(null)
  }, [])
  /**
   * Blur-driven finish for the editor of session `nonce`. Browsers fire `blur` when a focused element
   * is REMOVED, so an editor that is being replaced (Enter-split, ↑/↓ hand-off, ⌘E) must not be able
   * to end the session that replaces it.
   */
  const finishIfCurrent = useCallback((nonce: number) => {
    setEditingSession((cur) => (cur && cur.nonce === nonce ? null : cur))
  }, [])
  const trackOverlay = useCallback((open: boolean) => {
    overlayOpenRef.current = open
  }, [])

  const handleDraftChange = useCallback(
    (nextDraft: string, selection?: { start: number; end: number }) => {
      if (!session) return
      const { kind, anchor } = session
      const nextDoc = sessionDoc(session, blocks, nextDraft)
      // Typing something the rich surface cannot edit (a code fence, a table, `---`): continue in Markdown.
      const leavesRich = session.surface === 'rich' && !isRichDraft(nextDraft)
      setEditingSession({
        ...session,
        draft: nextDraft,
        syncedValue: nextDoc,
        ...(leavesRich ? { surface: 'source' as const, caret: selection ?? ('end' as const), nonce: (nonceRef.current += 1) } : {}),
      })
      commitDoc(nextDoc, kind === 'block' ? labels.edit((anchor ?? 0) + 1) : labels.insert, `${kind}-${anchor ?? 'end'}`)
      requestAnimationFrame(() => autoResizeTextarea(textareaRef.current))
    },
    [blocks, commitDoc, labels, session, textareaRef],
  )

  /** Enter in a paragraph / heading / quote: commit `before`, continue in a new block holding `after`. */
  const handleSplit = (before: string, after: string) => {
    if (!session) return
    const index = sessionIndex(session, blocks.length)
    const nextDoc = sessionDoc(session, blocks, after ? `${before}\n\n${after}` : before)
    commitDoc(nextDoc, labels.split, nextOp())
    const base = { baseDoc: nextDoc, syncedValue: nextDoc, caret: 'start' as const, nonce: (nonceRef.current += 1) }
    setEditingSession(
      after
        ? { ...base, kind: 'block', anchor: index + 1, draft: after, surface: surfaceFor(after) }
        : { ...base, kind: 'new', anchor: before ? index : index - 1, draft: '', surface: 'rich' },
    )
  }

  /** ⌘E: the same block, rich ↔ Markdown source, keeping the selection. */
  const toggleSurface = () => {
    if (!session) return
    const el = (session.surface === 'rich' ? richSurfaceRef.current : textareaRef.current) as SurfaceEl | null
    const caret = { start: el?.selectionStart ?? 0, end: el?.selectionEnd ?? 0 }
    if (session.surface === 'rich') {
      setEditingSession({ ...session, surface: 'source', caret, linkIndex: undefined, nonce: (nonceRef.current += 1) })
    } else if (isRichDraft(session.draft)) {
      setEditingSession({ ...session, surface: 'rich', caret, nonce: (nonceRef.current += 1) })
    }
  }

  /** ArrowUp / ArrowDown at the edge of the active block moves the editor to the neighbour. */
  const navigate = (direction: 'up' | 'down'): boolean => {
    if (!session) return false
    if (direction === 'up') {
      const prev = session.kind === 'new' ? (session.anchor ?? blocks.length - 1) : (session.anchor ?? 0) - 1
      if (prev < 0 || (hiddenFrontmatter && prev === 0)) return false
      openBlockAt(prev, { caret: 'end' })
      return true
    }
    const next = (session.anchor ?? 0) + 1
    if (session.kind !== 'block' || next >= blocks.length) return false
    openBlockAt(next, { caret: 'start' })
    return true
  }

  return {
    session,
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
  }
}
