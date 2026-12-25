import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, FolderInput, RotateCcw, SkipForward, Tag, Trash2, X } from 'lucide-react'
import { restoreTrash } from '../../api/endpoints/trash'
import { addCollectionItem, deleteAsset, formatTagLabel, listAssets, patchAsset, removeCollectionItem } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO, AssetStage, CollectionDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { useFocusTrap } from '../../components/ui/useFocusTrap'
import { useI18n } from '../../i18n'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import { useUIStore } from '../../state/ui'
import { buildFolderPathOptions } from './folderTree'
import { isEditableTarget } from './gridMetrics'
import { filterUnfiledSparkAssets, TriageCardDeck, TriageFolderPicker, TriageProgressRing, TriageTagPicker, TriageZeroState, type TriageCounts, type TriageExitDirection } from './TriageCardDeck'

export interface InboxTriageModalProps {
  open: boolean
  initialAssets: readonly AssetDTO[]
  folders: readonly CollectionDTO[]
  readOnly?: boolean
  onMutated: () => void
  onClose: () => void
}

interface TriageHistoryEntry {
  asset: AssetDTO
  action: 'curate' | 'folder' | 'skip' | 'trash'
  prevStage?: AssetStage
  folderId?: string
}

const ACTION_COUNTER_KEY: Record<TriageHistoryEntry['action'], keyof TriageCounts> = {
  curate: 'curated', folder: 'filed', skip: 'skipped', trash: 'trashed',
}

export function InboxTriageModal({ open, ...rest }: InboxTriageModalProps) {
  return open ? <InboxTriageSession {...rest} /> : null
}

function InboxTriageSession({ initialAssets, folders, readOnly = false, onMutated, onClose }: Omit<InboxTriageModalProps, 'open'>) {
  const { t } = useI18n()
  const gc = useGalleryCraftT()
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const pushToast = useUIStore((s) => s.pushToast)
  const reducedMotion = useUIStore((s) => s.reducedMotion)

  const seeded = useMemo(() => filterUnfiledSparkAssets(initialAssets), [initialAssets])
  const remoteSparks = useQuery({
    queryKey: ['vault', 'triage-sparks'],
    queryFn: ({ signal }) => listAssets({ stage: 'spark', limit: 60 }, signal),
    enabled: seeded.length === 0,
    staleTime: 10_000,
  })
  const remoteUnfiled = useMemo(
    () => filterUnfiledSparkAssets(remoteSparks.data?.items ?? []),
    [remoteSparks.data?.items],
  )

  const [localQueue, setLocalQueue] = useState<AssetDTO[] | null>(() => (seeded.length > 0 ? seeded : null))
  const queue = localQueue ?? remoteUnfiled
  const [initialTotal, setInitialTotal] = useState<number>(() => seeded.length)
  const effectiveTotal = Math.max(initialTotal, queue.length)

  const [history, setHistory] = useState<TriageHistoryEntry[]>([])
  const [counts, setCounts] = useState<TriageCounts>({ curated: 0, filed: 0, skipped: 0, trashed: 0 })
  const [exiting, setExiting] = useState<TriageExitDirection>(null)
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState<'folder' | 'tag' | null>(null)
  const [folderQuery, setFolderQuery] = useState('')
  const [folderCursor, setFolderCursor] = useState(0)
  const [tagDraft, setTagDraft] = useState('')
  const exitTimerRef = useRef<number | null>(null)

  useFocusTrap(true, dialogRef)

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current)
    }
  }, [])

  const current = queue[0] ?? null
  const folderOptions = useMemo(() => {
    const all = buildFolderPathOptions(folders)
    const q = folderQuery.trim().toLowerCase()
    return q ? all.filter((opt) => opt.pathLabel.toLowerCase().includes(q)) : all
  }, [folderQuery, folders])

  const advanceDeck = useCallback(
    (dir: Exclude<TriageExitDirection, null>, entry: TriageHistoryEntry) => {
      const counterKey = ACTION_COUNTER_KEY[entry.action]
      const commit = () => {
        exitTimerRef.current = null
        setInitialTotal((prev) => Math.max(prev, queue.length))
        setLocalQueue(queue.slice(1))
        setHistory((prev) => [...prev, entry])
        setCounts((prev) => ({ ...prev, [counterKey]: prev[counterKey] + 1 }))
        setExiting(null)
        setPicker(null)
        setFolderQuery('')
        setTagDraft('')
      }
      const noMotion =
        reducedMotion ||
        (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
      if (noMotion) { commit(); return }
      setExiting(dir)
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current)
      exitTimerRef.current = window.setTimeout(commit, 150)
    },
    [queue, reducedMotion],
  )

  const locked = busy || exiting !== null

  const runMutation = useCallback(
    async (task: () => Promise<void>) => {
      if (locked || readOnly) return
      setBusy(true)
      try {
        await task()
      } catch (err) {
        pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      } finally {
        setBusy(false)
      }
    },
    [locked, pushToast, readOnly, t],
  )

  const handleCurate = useCallback(
    () => runMutation(async () => {
      if (!current) return
      await patchAsset(current.id, { stage: 'curated' }, current.etag)
      onMutated()
      pushToast({ tone: 'success', title: gc('triage.curatedToast') })
      advanceDeck('curate', { asset: current, action: 'curate', prevStage: current.stage })
    }),
    [advanceDeck, current, gc, onMutated, pushToast, runMutation],
  )

  const handleRate = useCallback(
    (rating: number) => runMutation(async () => {
      if (!current) return
      const updated = await patchAsset(current.id, { rating }, current.etag)
      setLocalQueue([updated, ...queue.slice(1)])
      onMutated()
    }),
    [current, onMutated, queue, runMutation],
  )

  const handleFileToFolder = useCallback(
    (folderId: string, folderLabel: string) => runMutation(async () => {
      if (!current) return
      await addCollectionItem(folderId, current.id)
      onMutated()
      pushToast({ tone: 'success', title: gc('triage.filedToast', { name: folderLabel }) })
      advanceDeck('folder', { asset: current, action: 'folder', folderId })
    }),
    [advanceDeck, current, gc, onMutated, pushToast, runMutation],
  )

  const handleAddTag = useCallback(
    (rawTag: string) => {
      const clean = rawTag.trim().replace(/^#/, '')
      if (!clean) return
      return runMutation(async () => {
        if (!current) return
        const nextTags = Array.from(new Set([...(current.tags ?? []).map(formatTagLabel), clean]))
        const updated = await patchAsset(current.id, { tags: nextTags }, current.etag)
        setLocalQueue([updated, ...queue.slice(1)])
        setTagDraft('')
        setPicker(null)
        onMutated()
        pushToast({ tone: 'success', title: gc('triage.tagAdded', { tag: clean }) })
      })
    },
    [current, gc, onMutated, pushToast, queue, runMutation],
  )

  const handleSkip = useCallback(() => {
    if (!current || locked) return
    advanceDeck('skip', { asset: current, action: 'skip' })
  }, [advanceDeck, current, locked])

  const handleTrash = useCallback(
    () => runMutation(async () => {
      if (!current) return
      await deleteAsset(current.id, current.etag)
      onMutated()
      pushToast({ tone: 'info', title: gc('triage.trashedToast') })
      advanceDeck('trash', { asset: current, action: 'trash' })
    }),
    [advanceDeck, current, gc, onMutated, pushToast, runMutation],
  )

  const handleUndo = useCallback(async () => {
    if (locked || history.length === 0) return
    const last = history[history.length - 1]
    setBusy(true)
    try {
      let restored: AssetDTO = last.asset
      if (last.action === 'curate') {
        const fresh = await patchAsset(last.asset.id, { stage: last.prevStage ?? 'spark' })
        restored = fresh?.id ? fresh : { ...last.asset, stage: last.prevStage ?? 'spark', etag: undefined }
      } else if (last.action === 'folder' && last.folderId) {
        await removeCollectionItem(last.folderId, last.asset.id)
        restored = { ...last.asset, etag: undefined }
      } else if (last.action === 'trash') {
        await restoreTrash({ asset_ids: [last.asset.id] })
        restored = { ...last.asset, etag: undefined }
      }
      const key = ACTION_COUNTER_KEY[last.action]
      setHistory((prev) => prev.slice(0, -1))
      setLocalQueue([restored, ...queue])
      setCounts((prev) => ({ ...prev, [key]: Math.max(0, prev[key] - 1) }))
      onMutated()
      pushToast({ tone: 'success', title: gc('triage.undoneToast') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally { setBusy(false) }
  }, [gc, history, locked, onMutated, pushToast, queue, t])

  // A new card and its enabled buttons must take keyboard input in the same
  // frame. A passive effect leaves the previous card's locked handler active.
  useLayoutEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation()
        if (picker) setPicker(null); else onClose()
        return
      }
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey && !isEditableTarget(e.target)) {
        e.preventDefault(); e.stopPropagation(); void handleUndo(); return
      }
      if (isEditableTarget(e.target) || mod || e.altKey || !current) return
      const lower = e.key.toLowerCase()
      if (e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); void handleCurate() }
      else if (e.key >= '0' && e.key <= '5') { e.preventDefault(); e.stopPropagation(); void handleRate(Number(e.key)) }
      else if (lower === 'f') { e.preventDefault(); e.stopPropagation(); setFolderCursor(0); setPicker((p) => (p === 'folder' ? null : 'folder')) }
      else if (lower === 't') { e.preventDefault(); e.stopPropagation(); setPicker((p) => (p === 'tag' ? null : 'tag')) }
      else if (lower === 's') { e.preventDefault(); e.stopPropagation(); handleSkip() }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); void handleTrash() }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [current, handleCurate, handleRate, handleSkip, handleTrash, handleUndo, onClose, picker])

  const doneCount = history.length
  const totalCount = Math.max(effectiveTotal, doneCount + queue.length)
  const kbdCls = 'rounded-[var(--radius-micro,4px)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[length:var(--text-micro)] leading-[var(--leading-micro)] text-[var(--ink-2)]'
  const primaryKbdCls = 'rounded-[var(--radius-micro,4px)] bg-[var(--accent-fg)]/18 px-1.5 py-0.5 font-mono text-[length:var(--text-micro)] leading-[var(--leading-micro)] text-[var(--accent-fg)]'

  const modal = (
    <div
      data-testid="inbox-triage-modal"
      className="weft-backdrop-enter fixed inset-0 z-[75] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[6px]"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className="weft-glass-float weft-modal-enter relative flex w-full max-w-2xl flex-col overflow-hidden rounded-[var(--radius-overlay,18px)] border border-[var(--line-strong)] outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-surface)]/70 px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[length:var(--text-emph)] leading-[var(--leading-emph)] font-semibold text-[var(--ink)]">{gc('triage.title')}</h2>
            <p className="text-[length:var(--text-meta)] leading-[var(--leading-meta)] tabular-nums text-[var(--ink-2)]">{gc('triage.subtitle', { remaining: queue.length })}</p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <TriageProgressRing done={doneCount} total={totalCount} />
              <span data-testid="triage-progress-label" className="font-mono text-[length:var(--text-meta)] leading-[var(--leading-meta)] tabular-nums text-[var(--ink-2)]">
                {gc('triage.progress', { done: doneCount, total: totalCount })}
              </span>
            </div>
            <button type="button" data-testid="triage-close-btn" aria-label={gc('triage.close')} onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="relative flex flex-col gap-3 px-5 pt-5 pb-4">
          {current ? (
            <>
              <TriageCardDeck queue={queue} exiting={exiting} busy={busy || readOnly} onRate={(r) => void handleRate(r)} />
              {picker === 'folder' && (
                <TriageFolderPicker
                  query={folderQuery} cursor={folderCursor} options={folderOptions}
                  onChangeQuery={setFolderQuery} onChangeCursor={setFolderCursor}
                  onSelect={(id, label) => void handleFileToFolder(id, label)}
                />
              )}
              {picker === 'tag' && (
                <TriageTagPicker draft={tagDraft} busy={busy} onChangeDraft={setTagDraft} onSubmit={(tag) => void handleAddTag(tag)} />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="primary" data-testid="triage-curate-btn" disabled={locked || readOnly} onClick={() => void handleCurate()}>
                    <Check className="h-3.5 w-3.5" /><span>{gc('triage.curate')}</span><kbd className={primaryKbdCls}>Space</kbd>
                  </Button>
                  <Button size="sm" variant="secondary" data-testid="triage-folder-btn" disabled={locked || readOnly} onClick={() => setPicker((p) => (p === 'folder' ? null : 'folder'))}>
                    <FolderInput className="h-3.5 w-3.5" /><span>{gc('triage.folder')}</span><kbd className={kbdCls}>F</kbd>
                  </Button>
                  <Button size="sm" variant="secondary" data-testid="triage-tag-btn" disabled={locked || readOnly} onClick={() => setPicker((p) => (p === 'tag' ? null : 'tag'))}>
                    <Tag className="h-3.5 w-3.5" /><span>{gc('triage.tag')}</span><kbd className={kbdCls}>T</kbd>
                  </Button>
                  <Button size="sm" variant="ghost" data-testid="triage-skip-btn" disabled={locked} onClick={handleSkip}>
                    <SkipForward className="h-3.5 w-3.5" /><span>{gc('triage.skip')}</span><kbd className={kbdCls}>S</kbd>
                  </Button>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="ghost" data-testid="triage-undo-btn" disabled={locked || history.length === 0} onClick={() => void handleUndo()}>
                    <RotateCcw className="h-3.5 w-3.5" /><span>{gc('triage.undo')}</span>
                  </Button>
                  <Button size="sm" variant="danger" data-testid="triage-trash-btn" disabled={locked || readOnly} onClick={() => void handleTrash()}>
                    <Trash2 className="h-3.5 w-3.5" /><span>{gc('triage.trash')}</span>
                  </Button>
                </div>
              </div>
              <p className="text-center text-[length:var(--text-meta)] leading-[var(--leading-meta)] text-[var(--ink-3)]">{gc('triage.kbdHint')}</p>
            </>
          ) : (
            <TriageZeroState counts={counts} canUndo={history.length > 0} busy={busy} onUndo={() => void handleUndo()} onClose={onClose} />
          )}
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal
}
