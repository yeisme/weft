import { useCallback, useEffect, useRef } from 'react'
import { appendSourceBlock, purgeMarkdownUndo, registerMarkdownUndo } from '../../components/markdown/liveMarkdownBlocks'
import { toggleMarkdownTaskAtLine } from '../../components/markdown/markdownBlocks'
import { useI18n } from '../../i18n'

/** Owner key shared by every undo step of one project document. */
export const projectUndoKey = (projectId: string) => `md:${projectId}`

export interface RevisionSnapshot {
  title: string
  summary: string
  doc: string
}

/**
 * Unified-undo wiring for a project document. Each command applies an edit and records one
 * coalesced `markdown`-scope step (bursts on one channel merge); every step the document owns is
 * dropped when the editor unmounts, so undo can never target a document that is gone.
 */
export function useProjectDocUndo(projectId: string, doc: string, setDoc: (next: string) => void) {
  const { t } = useI18n()
  const undoKey = projectUndoKey(projectId)
  const docRef = useRef(doc)
  useEffect(() => {
    docRef.current = doc
  })
  useEffect(() => () => purgeMarkdownUndo(undoKey), [undoKey])

  const commitDoc = useCallback(
    (next: string | ((prev: string) => string), label: string, channel: string): string => {
      const prev = docRef.current
      const nextDoc = typeof next === 'function' ? next(prev) : next
      registerMarkdownUndo({ label, coalesceKey: `${undoKey}:${channel}`, prev, next: nextDoc, apply: setDoc })
      docRef.current = nextDoc // two commands in one tick must chain, not share a stale baseline
      setDoc(nextDoc)
      return nextDoc
    },
    [setDoc, undoKey],
  )
  const sourceLabel = t('mdx.undo.source')
  return {
    undoKey,
    commitDoc,
    /** Source / split textarea and format-bar edits. */
    editSource: (next: string) => commitDoc(next, sourceLabel, 'source'),
    /** Appends a block (e.g. an asset reference) after the current content. */
    appendBlock: (raw: string) => commitDoc((prev) => appendSourceBlock(prev, raw), sourceLabel, 'source'),
    toggleTask: (lineIndex: number, checked: boolean) =>
      commitDoc((prev) => toggleMarkdownTaskAtLine(prev, lineIndex, checked), t('mdx.undo.toggleTask'), `task-${lineIndex}`),
  }
}

export type ProjectDocUndo = ReturnType<typeof useProjectDocUndo>
