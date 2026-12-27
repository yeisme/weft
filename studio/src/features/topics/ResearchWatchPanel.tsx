import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { canvasQueryKeys, createCanvasNode, deleteCanvasNode } from '../../api/endpoints/canvas'
import {
  listResearchDigests,
  listResearchWatches,
  markResearchDigestRead,
  researchQueryKeys,
  runResearchWatch,
  updateResearchWatch,
  type ResearchDigestDTO,
  type ResearchTargetKind,
  type ResearchWatchDTO,
} from '../../api/endpoints/research'
import type { AssetDTO } from '../../api/types.gen'
import { Choice } from '../../components/page/PageBar'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from '../vault/undoEvent'
import { ResearchDigestCard } from './ResearchDigestCard'
import { ResearchWatchItemCard } from './ResearchWatchItemCard'
import { ResearchWatchModal } from './ResearchWatchModal'

export interface ResearchWatchPanelProps {
  targetKind: ResearchTargetKind
  targetId: string
  defaultName: string
  defaultUrls?: string[]
  highlightedDigestId?: string | null
  assetsById: Map<string, AssetDTO>
  readOnly: boolean
  onOpenAsset: (assetId: string) => void
}

export function ResearchWatchPanel({
  targetKind,
  targetId,
  defaultName,
  defaultUrls = [],
  highlightedDigestId = null,
  assetsById,
  readOnly,
  onOpenAsset,
}: ResearchWatchPanelProps) {
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [modalState, setModalState] = useState<{ open: boolean; watch: ResearchWatchDTO | null }>({
    open: false,
    watch: null,
  })
  const [runningWatchId, setRunningWatchId] = useState<string | null>(null)
  const [markingDigestId, setMarkingDigestId] = useState<string | null>(null)
  const [sendingDigestId, setSendingDigestId] = useState<string | null>(null)
  const [optimisticDigests, setOptimisticDigests] = useState<ResearchDigestDTO[]>([])

  const watchParams = useMemo(
    () => ({ target_kind: targetKind, target_id: targetId }),
    [targetId, targetKind],
  )

  const watchesQuery = useQuery({
    queryKey: researchQueryKeys.watches(watchParams),
    queryFn: ({ signal }) => listResearchWatches(watchParams, signal),
    retry: false,
  })

  const digestsQuery = useQuery({
    queryKey: researchQueryKeys.digests({ ...watchParams, limit: 12 }),
    queryFn: ({ signal }) => listResearchDigests({ ...watchParams, limit: 12 }, signal),
    retry: false,
  })

  const watches = useMemo(() => watchesQuery.data?.watches ?? [], [watchesQuery.data?.watches])

  const digests = useMemo(() => {
    const server = digestsQuery.data?.digests ?? []
    const seen = new Set(server.map((d) => d.id))
    return [...optimisticDigests.filter((d) => !seen.has(d.id)), ...server]
  }, [digestsQuery.data?.digests, optimisticDigests])

  const unreadCount = useMemo(() => digests.filter((d) => !d.read_at).length, [digests])

  const invalidateResearch = () => {
    void qc.invalidateQueries({ queryKey: researchQueryKeys.watchesAll })
    void qc.invalidateQueries({ queryKey: researchQueryKeys.digestsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
  }

  const handleRunNow = async (watch: ResearchWatchDTO) => {
    if (readOnly || runningWatchId) return
    setRunningWatchId(watch.id)
    try {
      const res = await runResearchWatch(watch.id, { force: true })
      if (res.digest) {
        setOptimisticDigests((prev) => [res.digest, ...prev.filter((d) => d.id !== res.digest.id)])
      }
      pushToast({ tone: 'success', title: st('research.ranToast') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, st('research.runFailed')) })
    } finally {
      invalidateResearch() // a run that failed has changed the watch as well
      setRunningWatchId(null)
    }
  }

  const handleToggleEnabled = async (watch: ResearchWatchDTO) => {
    if (readOnly) return
    try {
      await updateResearchWatch(watch.id, { enabled: !watch.enabled })
      invalidateResearch()
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleMarkRead = async (digest: ResearchDigestDTO) => {
    if (readOnly || markingDigestId) return
    setMarkingDigestId(digest.id)
    try {
      const res = await markResearchDigestRead(digest.id)
      setOptimisticDigests((prev) =>
        prev.map((d) =>
          d.id === digest.id ? (res.digest ?? { ...d, read_at: new Date().toISOString() }) : d,
        ),
      )
      invalidateResearch()
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setMarkingDigestId(null)
    }
  }

  const handleSendToCanvas = async (digest: ResearchDigestDTO) => {
    if (readOnly || sendingDigestId) return
    setSendingDigestId(digest.id)
    try {
      const created = await createCanvasNode({
        board_id: 'default',
        kind: 'digest',
        ref_id: digest.id,
        title: digest.title,
        body_md: digest.diff_highlights?.[0] || digest.summary_md,
        x: 160 + Math.round(Math.random() * 120),
        y: 140 + Math.round(Math.random() * 100),
        w: 284,
        h: 176,
        color: 'blue',
      })
      void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
      pushToast({ tone: 'success', title: st('research.sentToCanvasToast') })
      let nodeId = created.id
      emitWeftUndo({
        label: st('ctx.undoCanvasAdd', { title: digest.title }),
        undo: async () => {
          await deleteCanvasNode(nodeId)
          void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
        },
        redo: async () => {
          const recreated = await createCanvasNode({
            board_id: 'default',
            kind: 'digest',
            ref_id: digest.id,
            title: digest.title,
            body_md: digest.diff_highlights?.[0] || digest.summary_md,
            x: created.x,
            y: created.y,
            w: created.w,
            h: created.h,
            color: 'blue',
          })
          nodeId = recreated.id
          void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
        },
      })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSendingDigestId(null)
    }
  }

  const every = watches[0] && (watches[0].schedule === '6h' || watches[0].schedule === 'weekly') ? watches[0].schedule : 'daily'
  const failed = (testId: string, words: string, again: () => void) => (
    <div data-testid={testId} role="alert" className="weft-part-none flex items-center gap-3">
      <span className="text-[var(--danger)]">{words}</span>
      <button type="button" className="weft-chip" data-size="sm" onClick={again}>{st('research.retry')}</button>
    </div>
  )

  return (
    <section data-testid="research-watch-panel" className="weft-part">
      <header className="weft-part-head">
        <h2>{st('research.panelTitle')}</h2>
        {unreadCount > 0 && <small className="text-[var(--signal)]">{st('research.unreadCount', { count: unreadCount })}</small>}
        <p>{st('research.emptyWatches')}</p>
      </header>

      <div className="weft-part-body">
        {watchesQuery.isError ? failed('research-watches-error', st('research.watchesError'), () => void watchesQuery.refetch())
          : watches.map((watch) => (
            <ResearchWatchItemCard key={watch.id} watch={watch} isRunning={runningWatchId === watch.id || watch.last_status === 'running'} readOnly={readOnly} onRunNow={(w) => void handleRunNow(w)} onToggleEnabled={(w) => void handleToggleEnabled(w)} onEdit={(w) => setModalState({ open: true, watch: w })} />
          ))}
        {!readOnly && !watchesQuery.isError && (
          <div className="flex min-h-[42px] flex-wrap items-center justify-between gap-2">
            <button type="button" className="weft-tool -ml-3" data-testid="research-new-watch-btn" onClick={() => setModalState({ open: true, watch: null })}><Plus className="h-4 w-4" /><span>{st('research.newWatch')}</span></button>
            {watches.length > 0 && (
              <Choice label={zh ? '多久看一次' : 'How often'} value={every} onChange={(schedule) => void Promise.all(watches.map((watch) => updateResearchWatch(watch.id, { schedule }))).then(invalidateResearch)} options={[
                { value: '6h', label: m20t('topics.cadenceRealtime'), testId: 'watch-cadence-realtime' },
                { value: 'daily', label: m20t('topics.cadenceDaily'), testId: 'watch-cadence-daily' },
                { value: 'weekly', label: m20t('topics.cadenceWeekly'), testId: 'watch-cadence-weekly' },
              ]} />
            )}
          </div>
        )}

        {digestsQuery.isError ? failed('research-digests-error', st('research.digestsError'), () => void digestsQuery.refetch()) : digests.length > 0 && (
          <div data-testid="research-digests-list" className="mt-3">
            {digests.map((digest) => (
              <ResearchDigestCard key={digest.id} digest={digest} highlighted={highlightedDigestId === digest.id} assetsById={assetsById} readOnly={readOnly} markingRead={markingDigestId === digest.id} sendingToCanvas={sendingDigestId === digest.id}
                onMarkRead={(d) => void handleMarkRead(d)} onSendToCanvas={(d) => void handleSendToCanvas(d)} onOpenAsset={onOpenAsset} />
            ))}
          </div>
        )}
      </div>

      {modalState.open && (
        <ResearchWatchModal
          key={modalState.watch ? modalState.watch.id : `new-watch-${targetId}`}
          open={modalState.open}
          targetKind={targetKind}
          targetId={targetId}
          defaultName={defaultName}
          defaultUrls={defaultUrls}
          watch={modalState.watch}
          readOnly={readOnly}
          onClose={() => setModalState({ open: false, watch: null })}
        />
      )}
    </section>
  )
}
