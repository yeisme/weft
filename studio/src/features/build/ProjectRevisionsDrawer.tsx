import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { History, Loader2, RefreshCw, X } from 'lucide-react'
import {
  historyQueryKeys,
  listProjectRevisions,
  restoreProjectRevision,
  type ProjectRevisionDTO,
} from '../../api/endpoints/changes'
import { updateProject } from '../../api/endpoints/projects'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { RevisionCard, formatRevisionWhen } from './RevisionCard'
import type { RevisionView } from './revisionDiff'
import { projectUndoKey } from './useProjectDocUndo'

export { projectUndoKey, useProjectDocUndo, type RevisionSnapshot } from './useProjectDocUndo'
import type { RevisionSnapshot } from './useProjectDocUndo'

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
 * Order-insensitive, O(n) line summary of switching `from` → `to`: lines only in `to` are added,
 * lines only in `from` are removed (blank lines ignored). Cheap enough for every list row.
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

let restoreSeq = 0
/** Unique per restore so two restores never coalesce into one undo step. */
function nextRestoreId(): number {
  restoreSeq += 1
  return restoreSeq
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
  /** Persist the current draft before a restore replaces it, so unsaved work is never lost. */
  onSaveCurrentDraft?: () => Promise<void>
}

/**
 * #32 Revision history drawer with `Rendered preview | Visual line diff` and a two-step restore
 * confirmation. Restoring first saves the current draft (the backend also snapshots it as a
 * revision), then swaps the document; the swap stays reversible through the unified undo stack.
 */
export function ProjectRevisionsDrawer({ open, projectId, readOnly = false, current, onClose, onApply, onSaveCurrentDraft }: ProjectRevisionsDrawerProps) {
  const { locale, t } = useI18n()
  const dt = useDocsT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const onApplyRef = useRef(onApply)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [view, setView] = useState<RevisionView>('rendered')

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

  const refreshRevisions = () => void qc.invalidateQueries({ queryKey: historyQueryKeys.revisions(projectId) })

  const handleRestore = async (rev: ProjectRevisionDTO) => {
    if (readOnly || restoringId) return
    setRestoringId(rev.id)
    const before: RevisionSnapshot = { ...current }
    const after: RevisionSnapshot = { title: rev.title, summary: rev.summary, doc: rev.markdown_doc }
    const when = formatRevisionWhen(rev.created_at, locale)
    try {
      // Save first: the restore overwrites title / summary / body, so an unsaved draft would be lost.
      if (onSaveCurrentDraft) await onSaveCurrentDraft()
      await restoreProjectRevision(projectId, rev.id)
      onApplyRef.current(after)
      useUndoStore.getState().push({
        label: t('revisions.undoLabel', { time: when }),
        scope: 'markdown',
        coalesceKey: `${projectUndoKey(projectId)}:revision:${rev.id}:${nextRestoreId()}`,
        undo: async () => {
          await updateProject(projectId, { title: before.title, summary: before.summary, markdown_doc: before.doc })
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
    } catch {
      pushToast({ tone: 'error', title: t('revisions.restoreFailed') })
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

        {revisions.length > 0 && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-1.5">
            <div role="group" aria-label={dt('revisionViewLabel')} className="inline-flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--bg-well)] p-0.5">
              {(['rendered', 'diff'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  data-testid={`revision-view-${v}`}
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={`rounded-[var(--radius-control-sm)] px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                    view === v ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-xs' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  {v === 'rendered' ? dt('revisionViewRendered') : dt('revisionViewDiff')}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {query.isError ? (
            <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
              <p className="text-xs text-[var(--ink-3)]">{t('revisions.error')}</p>
              <button
                type="button"
                data-testid="revisions-retry"
                onClick={() => void query.refetch()}
                className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                {t('common.refresh')}
              </button>
            </div>
          ) : query.isLoading ? (
            <p className="flex items-center justify-center gap-1.5 px-2 py-6 text-xs text-[var(--ink-3)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t('revisions.loading')}
            </p>
          ) : revisions.length === 0 ? (
            <p
              data-testid="revisions-empty"
              className="rounded-[var(--radius-card)] bg-[var(--bg-well)] px-4 py-6 text-center text-xs leading-relaxed text-[var(--ink-3)]"
            >
              {t('revisions.empty')}
            </p>
          ) : (
            <ul className="space-y-2.5">
              {revisions.map((rev) => (
                <RevisionCard
                  key={rev.id}
                  rev={rev}
                  currentDoc={current.doc}
                  diff={diffs.get(rev.id) ?? { added: 0, removed: 0, total: 0 }}
                  readOnly={readOnly}
                  restoring={restoringId !== null}
                  view={view}
                  onRestore={() => void handleRestore(rev)}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
  return typeof document !== 'undefined' ? createPortal(drawer, document.body) : drawer
}
