import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, History, Loader2, RotateCcw, X } from 'lucide-react'
import {
  historyQueryKeys,
  listProjectRevisions,
  restoreProjectRevision,
  type ProjectRevisionDTO,
} from '../../api/endpoints/changes'
import { updateProject } from '../../api/endpoints/projects'
import {
  appendSourceBlock,
  purgeMarkdownUndo,
  registerMarkdownUndo,
} from '../../components/markdown/liveMarkdownBlocks'
import { toggleMarkdownTaskAtLine } from '../../components/markdown/markdownBlocks'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'

/** Owner key shared by every undo step of one project document. */
export const projectUndoKey = (projectId: string) => `md:${projectId}`

let restoreSeq = 0

/** Unique per restore so two restores never coalesce into one undo step. */
function nextRestoreId(): number {
  restoreSeq += 1
  return restoreSeq
}

/**
 * Unified-undo wiring for a project document. Each command applies an edit and records one
 * coalesced `markdown`-scope step (bursts on one channel merge); every step the document owns is
 * dropped when the editor unmounts, so undo can never target a document that is gone.
 */
export function useProjectDocUndo(
  projectId: string,
  doc: string,
  setDoc: (next: string) => void,
) {
  const { t } = useI18n()
  const undoKey = projectUndoKey(projectId)
  const docRef = useRef(doc)
  useEffect(() => {
    docRef.current = doc
  })
  useEffect(() => () => purgeMarkdownUndo(undoKey), [undoKey])

  const commitDoc = useCallback(
    (next: string | ((prev: string) => string), label: string, channel: string) => {
      const prev = docRef.current
      const nextDoc = typeof next === 'function' ? next(prev) : next
      registerMarkdownUndo({ label, coalesceKey: `${undoKey}:${channel}`, prev, next: nextDoc, apply: setDoc })
      docRef.current = nextDoc // two commands in one tick must chain, not share a stale baseline
      setDoc(nextDoc)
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
      commitDoc(
        (prev) => toggleMarkdownTaskAtLine(prev, lineIndex, checked),
        t('mdx.undo.toggleTask'),
        `task-${lineIndex}`,
      ),
  }
}

export interface RevisionSnapshot {
  title: string
  summary: string
  doc: string
}

export interface LineDiffSummary {
  added: number
  removed: number
  total: number
}

function lineCounts(doc: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const line of doc.replace(/\r\n/g, '\n').split('\n')) {
    if (line.trim() === '') continue
    counts.set(line, (counts.get(line) ?? 0) + 1)
  }
  return counts
}

/**
 * Line-level summary of what switching `from` → `to` changes: lines only in `to` count as added,
 * lines only in `from` as removed (blank lines ignored). Order-insensitive and O(n) so it stays
 * cheap for long documents.
 */
export function summarizeLineDiff(from: string, to: string): LineDiffSummary {
  const before = lineCounts(from)
  const after = lineCounts(to)
  let added = 0
  let removed = 0
  let total = 0
  for (const [line, n] of after) {
    total += n
    added += Math.max(0, n - (before.get(line) ?? 0))
  }
  for (const [line, n] of before) removed += Math.max(0, n - (after.get(line) ?? 0))
  return { added, removed, total }
}

export interface ProjectRevisionsDrawerProps {
  open: boolean
  projectId: string
  readOnly?: boolean
  /** Live editor state, including unsaved edits — what undo brings back after a restore. */
  current: RevisionSnapshot
  onClose: () => void
  /** Replace the editor (and its saved baseline) with this snapshot. */
  onApply: (snapshot: RevisionSnapshot) => void
}

export function ProjectRevisionsDrawer({
  open,
  projectId,
  readOnly = false,
  current,
  onClose,
  onApply,
}: ProjectRevisionsDrawerProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const onApplyRef = useRef(onApply)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [restoringId, setRestoringId] = useState<string | null>(null)

  useEffect(() => {
    onApplyRef.current = onApply
  })

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, open])

  const query = useQuery({
    queryKey: historyQueryKeys.revisions(projectId),
    queryFn: ({ signal }) => listProjectRevisions(projectId, signal),
    enabled: open && Boolean(projectId),
    staleTime: 0,
    retry: false,
  })

  const revisions = useMemo(
    () => [...(query.data?.items ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [query.data?.items],
  )
  const diffs = useMemo(
    () => new Map(revisions.map((rev) => [rev.id, summarizeLineDiff(current.doc, rev.markdown_doc)])),
    [current.doc, revisions],
  )

  const formatWhen = (iso: string) => {
    const date = new Date(iso)
    return Number.isNaN(date.getTime())
      ? iso
      : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
  }

  const refreshRevisions = () =>
    void qc.invalidateQueries({ queryKey: historyQueryKeys.revisions(projectId) })

  const handleRestore = async (rev: ProjectRevisionDTO) => {
    if (readOnly || restoringId) return
    setRestoringId(rev.id)
    const before: RevisionSnapshot = { ...current }
    const after: RevisionSnapshot = { title: rev.title, summary: rev.summary, doc: rev.markdown_doc }
    const when = formatWhen(rev.created_at)
    try {
      await restoreProjectRevision(projectId, rev.id)
      onApplyRef.current(after)
      useUndoStore.getState().push({
        label: t('revisions.undoLabel', { time: when }),
        scope: 'markdown',
        coalesceKey: `${projectUndoKey(projectId)}:revision:${rev.id}:${nextRestoreId()}`,
        undo: async () => {
          await updateProject(projectId, {
            title: before.title,
            summary: before.summary,
            markdown_doc: before.doc,
          })
          onApplyRef.current(before)
          refreshRevisions()
        },
        redo: async () => {
          await restoreProjectRevision(projectId, rev.id)
          onApplyRef.current(after)
          refreshRevisions()
        },
      })
      refreshRevisions()
      pushToast({ tone: 'success', title: t('revisions.restoredToast', { time: when }) })
      onClose()
    } catch (err) {
      pushToast({
        tone: 'error',
        title: t('revisions.restoreFailed'),
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setRestoringId(null)
    }
  }

  if (!open) return null

  const drawer = (
    <div
      data-testid="revisions-overlay"
      className="fixed inset-0 z-[75] flex justify-end bg-black/30 backdrop-blur-[3px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('revisions.title')}
        data-testid="revisions-drawer"
        className="flex h-full w-full max-w-[440px] flex-col border-l border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-[var(--ink)]">
              <History className="h-3.5 w-3.5 text-[var(--ink-2)]" />
              <span>{t('revisions.title')}</span>
              {revisions.length > 0 && (
                <span className="rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                  {revisions.length}
                </span>
              )}
            </h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-2)]">
              {readOnly ? t('revisions.readOnly') : t('revisions.subtitle')}
            </p>
          </div>
          <button
            type="button"
            data-testid="revisions-close"
            aria-label={t('revisions.close')}
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {query.isError ? (
            <p className="px-2 py-6 text-center text-xs text-[var(--ink-3)]">{t('revisions.error')}</p>
          ) : query.isLoading ? (
            <p className="flex items-center justify-center gap-1.5 px-2 py-6 text-xs text-[var(--ink-3)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t('revisions.loading')}
            </p>
          ) : revisions.length === 0 ? (
            <p
              data-testid="revisions-empty"
              className="rounded-[12px] border border-dashed border-[var(--line)] px-4 py-6 text-center text-xs leading-relaxed text-[var(--ink-3)]"
            >
              {t('revisions.empty')}
            </p>
          ) : (
            <ul className="space-y-2.5">
              {revisions.map((rev) => {
                const diff = diffs.get(rev.id) ?? { added: 0, removed: 0, total: 0 }
                const unchanged = rev.markdown_doc === current.doc
                const previewing = previewId === rev.id
                return (
                  <li
                    key={rev.id}
                    data-testid={`revision-item-${rev.id}`}
                    className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--ink)]">
                          {formatWhen(rev.created_at)}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--ink-2)]">
                          {rev.title}
                        </div>
                      </div>
                      {rev.reason && (
                        <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[9px] font-medium text-[var(--ink-2)]">
                          {locale === 'zh-CN'
                            ? ({ edit: '手动保存', restore: '版本还原', autosave: '自动保存' }[rev.reason] ?? rev.reason)
                            : ({ edit: 'Edit', restore: 'Restore', autosave: 'Autosave' }[rev.reason] ?? rev.reason)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--ink-3)]">
                      {rev.actor && (
                        <span>
                          {t('revisions.actor', {
                            actor:
                              rev.actor === 'user'
                                ? locale === 'zh-CN'
                                  ? '我'
                                  : 'You'
                                : rev.actor,
                          })}
                        </span>
                      )}
                      <span>{t('revisions.chars', { count: rev.char_count.toLocaleString() })}</span>
                    </div>
                    <div
                      data-testid={`revision-diff-${rev.id}`}
                      className="mt-1.5 font-mono text-[10px] tabular-nums text-[var(--ink-2)]"
                    >
                      {unchanged
                        ? t('revisions.sameAsCurrent')
                        : t('revisions.diffSummary', {
                            added: diff.added,
                            removed: diff.removed,
                            total: diff.total,
                          })}
                    </div>

                    <div className="mt-2.5 flex items-center gap-1.5">
                      <Button
                        size="xs"
                        variant="ghost"
                        data-testid={`revision-preview-btn-${rev.id}`}
                        aria-pressed={previewing}
                        onClick={() => setPreviewId(previewing ? null : rev.id)}
                      >
                        {previewing ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        <span>{previewing ? t('revisions.hidePreview') : t('revisions.preview')}</span>
                      </Button>
                      <Button
                        size="xs"
                        variant="secondary"
                        data-testid={`revision-restore-${rev.id}`}
                        disabled={readOnly || unchanged || restoringId !== null}
                        title={readOnly ? t('revisions.readOnly') : undefined}
                        onClick={() => void handleRestore(rev)}
                      >
                        {restoringId === rev.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3 w-3" />
                        )}
                        <span>
                          {restoringId === rev.id ? t('revisions.restoring') : t('revisions.restore')}
                        </span>
                      </Button>
                    </div>

                    {previewing && (
                      <div className="mt-2.5 max-h-64 overflow-auto rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5">
                        <WeftMarkdown
                          content={rev.markdown_doc}
                          compact
                          showToolbar={false}
                          hideMeta
                          testId={`revision-preview-${rev.id}`}
                        />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
  return typeof document !== 'undefined' ? createPortal(drawer, document.body) : drawer
}
