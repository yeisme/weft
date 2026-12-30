import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { historyQueryKeys, listProjectRevisions, restoreProjectRevision } from '../../api/endpoints/changes'
import { WeftAPIError } from '../../api/client'
import { updateProject } from '../../api/endpoints/projects'
import { LoadingRows } from '../../components/page/LoadingRows'
import { Tooltip } from '../../components/ui/Tooltip'
import { useFocusTrap } from '../../components/ui/useFocusTrap'
import { takeModalEscape } from '../../components/ui/useModalLayer'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { undoTrouble } from '../../state/undoTrouble'
import '../../components/page/page.css'
import { RevisionCard } from './RevisionCard'
import { restoredVersion, versionCues, versionsOf, whenWords, type Version } from './revisionWords'
import { projectUndoKey, type RevisionSnapshot } from './useProjectDocUndo'
import './revisions.css'

/** As many records as the service keeps of one document. */
const KEPT = 30

let restoreSeq = 0
/** Unique per restore so two restores never coalesce into one undo step. */
const nextRestoreId = () => (restoreSeq += 1)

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
 * The earlier versions of a document, one line each. Going back to one takes a single press: the draft is saved first, the
 * service keeps what was there as one more version, and the step is on the undo stack.
 */
export function ProjectRevisionsDrawer({ open, projectId, readOnly = false, current, onClose, onApply }: ProjectRevisionsDrawerProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const panel = useRef<HTMLDivElement>(null)
  const onApplyRef = useRef(onApply)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [restoreFailed, setRestoreFailed] = useState(false)
  const [openKey, setOpenKey] = useState('')
  const [wasOpen, setWasOpen] = useState(open)
  // Another look begins with every line closed: what was open may not be there any more.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (!open) {
      setOpenKey('')
      setRestoreFailed(false)
    }
  }

  useEffect(() => {
    onApplyRef.current = onApply
  })
  useFocusTrap(open, panel)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (takeModalEscape(e, panel.current) && !restoringId) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, open, restoringId])

  const query = useQuery({
    queryKey: historyQueryKeys.revisions(projectId),
    queryFn: ({ signal }) => listProjectRevisions(projectId, signal),
    enabled: open && Boolean(projectId),
    staleTime: 0,
    retry: false,
  })

  const records = useMemo(
    () => [...(query.data?.items ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [query.data?.items],
  )
  const versions = useMemo(
    () => versionsOf(records, { title: current.title, summary: current.summary, doc: current.doc }),
    [records, current.title, current.summary, current.doc],
  )
  const cues = useMemo(() => versionCues(versions, zh), [versions, zh])

  const refresh = () => void qc.invalidateQueries({ queryKey: historyQueryKeys.revisions(projectId) })

  const restore = async (version: Version, distance: number) => {
    const id = version.id
    if (!id || readOnly || restoringId) return
    setRestoreFailed(false)
    setRestoringId(id)
    const before: RevisionSnapshot = { ...current }
    const after = version.state
    const when = version.made ? whenWords(version.made.created_at, zh) : zh ? '更早' : 'earlier'
    try {
      // Pass the current draft directly to :restore so the backend snapshots it atomically
      // without trimming a 30th target revision before restoring it.
      await restoreProjectRevision(projectId, id, {
        title: before.title,
        summary: before.summary,
        markdown_doc: before.doc,
      })
      onApplyRef.current(after)
      const step = useUndoStore.getState().push({
        label: t('revisions.undoLabel', { time: when }),
        scope: 'markdown',
        coalesceKey: `${projectUndoKey(projectId)}:revision:${id}:${nextRestoreId()}`,
        undo: async () => {
          await updateProject(projectId, { title: before.title, summary: before.summary, markdown_doc: before.doc })
          onApplyRef.current(before)
          refresh()
        },
        redo: async () => {
          try {
            await restoreProjectRevision(projectId, id)
          } catch (err) {
            // Restoring the oldest record can itself evict it. Only replay the snapshot on this specific failure.
            if (!(err instanceof WeftAPIError) || err.status !== 404) throw err
            await updateProject(projectId, { title: after.title, summary: after.summary, markdown_doc: after.doc })
          }
          onApplyRef.current(after)
          refresh()
        },
      })
      refresh()
      // Nothing was asked beforehand, so the way back is offered right here.
      pushToast({
        tone: 'success',
        title: restoredVersion(version.made ? when : undefined, cues[distance] ? distance : 0, zh),
        action: {
          label: zh ? '撤销' : 'Undo',
          run: () => void useUndoStore.getState().undoStep(step).catch((err: unknown) => pushToast(undoTrouble(err, zh ? '没能撤销' : 'Could not undo that'))),
        },
      })
      onClose()
    } catch {
      setRestoreFailed(true)
      refresh()
    } finally {
      setRestoringId(null)
    }
  }

  if (!open) return null

  const drawer = (
    <div
      data-testid="revisions-overlay"
      className="fixed inset-0 z-[var(--z-modal)] flex justify-end bg-[var(--scrim)]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !restoringId) onClose()
      }}
    >
      <div ref={panel} role="dialog" aria-modal="true" aria-label={t('revisions.title')} data-testid="revisions-drawer" tabIndex={-1} className="weft-revs">
        <header className="weft-revs-head">
          <div>
            <h2>{t('revisions.title')}</h2>
            <p>{readOnly ? t('revisions.readOnly') : zh ? '回到旧版本时，现在这一版也会留下，随时能撤销。' : 'Restoring saves your current version. You can undo it.'}</p>
          </div>
          <Tooltip label={t('revisions.close')} keys={['Esc']}>
            <button type="button" className="weft-icon-btn" data-testid="revisions-close" aria-label={t('revisions.close')} disabled={!!restoringId} onClick={onClose}>
              <X size={16} />
            </button>
          </Tooltip>
        </header>

        {restoreFailed && <p role="alert" className="weft-say mx-4" data-tone="bad">{t('revisions.restoreFailed')}</p>}
        <div className="weft-revs-list">
          {query.isError ? (
            <p className="weft-part-none" role="alert">
              <span>{t('revisions.error')}</span>
              <button type="button" className="weft-tool" data-testid="revisions-retry" onClick={() => void query.refetch()}>{zh ? '再试一次' : 'Try again'}</button>
            </p>
          ) : query.isLoading ? (
            <LoadingRows label={t('revisions.loading')} />
          ) : versions.length === 0 ? (
            <p className="weft-part-none" data-testid="revisions-empty">{zh ? '还没有历史版本。改过并保存之后就有了。' : 'Your first edit will appear here when you save.'}</p>
          ) : (
            <ol>
              {versions.map((version, i) => (
                <RevisionCard
                  key={version.key}
                  version={version}
                  cue={cues[i]}
                  before={versions[i + 1]?.state}
                  current={versions[0].state}
                  open={openKey === version.key}
                  readOnly={readOnly}
                  restoring={restoringId === null ? null : restoringId === version.id ? 'this' : 'other'}
                  onOpen={() => setOpenKey(openKey === version.key ? '' : version.key)}
                  onRestore={() => void restore(version, i)}
                />
              ))}
            </ol>
          )}
          {records.length >= KEPT && <p className="weft-part-none">{zh ? `只保留最近 ${KEPT} 次改动，再早的已经清掉了。` : `Only the last ${KEPT} changes are kept.`}</p>}
        </div>
      </div>
    </div>
  )
  return typeof document !== 'undefined' ? createPortal(drawer, document.body) : drawer
}
