import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Radar } from 'lucide-react'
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
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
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
  const { t } = useI18n()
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
      invalidateResearch()
      pushToast({ tone: 'success', title: st('research.ranToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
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

  return (
    <section
      data-testid="research-watch-panel"
      className="mt-6 space-y-4 rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)]/80 p-4 weft-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--signal-bg)] text-[var(--signal)]">
            <Radar className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[13.5px] font-semibold tracking-tight text-[var(--ink)]">
                {st('research.panelTitle')}
              </h3>
              {unreadCount > 0 && (
                <Badge tone="signal" className="text-[10px]">
                  {st('research.unreadCount', { count: unreadCount })}
                </Badge>
              )}
              {digests.length > 0 && (
                <Badge tone="neutral" className="text-[10px]">
                  {m20t('topics.digestCount', { count: digests.length })}
                </Badge>
              )}
            </div>
            <p className="truncate text-[11.5px] text-[var(--ink-2)]">
              {st('research.panelSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && watches.length > 0 && (
            <SegmentedPill<'6h' | 'daily' | 'weekly'>
              value={
                watches[0].schedule === '6h' ||
                watches[0].schedule === 'daily' ||
                watches[0].schedule === 'weekly'
                  ? watches[0].schedule
                  : 'daily'
              }
              onChange={(schedule) => {
                void Promise.all(
                  watches.map((w) => updateResearchWatch(w.id, { schedule })),
                ).then(() => invalidateResearch())
              }}
              size="xs"
              ariaLabel={m20t('topics.watchCadenceAria')}
              options={[
                { value: '6h', label: m20t('topics.cadenceRealtime'), testId: 'watch-cadence-realtime' },
                { value: 'daily', label: m20t('topics.cadenceDaily'), testId: 'watch-cadence-daily' },
                { value: 'weekly', label: m20t('topics.cadenceWeekly'), testId: 'watch-cadence-weekly' },
              ]}
            />
          )}
          {!readOnly && (
            <Button
              size="sm"
              variant={watches.length === 0 ? 'primary' : 'secondary'}
              data-testid="research-new-watch-btn"
              onClick={() => setModalState({ open: true, watch: null })}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{st('research.newWatch')}</span>
            </Button>
          )}
        </div>
      </div>

      {watchesQuery.isError ? (
        <div
          data-testid="research-watches-error"
          className="flex flex-col items-center gap-2 rounded-[12px] bg-[var(--danger-bg)]/45 px-4 py-5 text-center"
        >
          <p className="text-xs text-[var(--danger)]">{st('research.watchesError')}</p>
          <Button size="xs" variant="secondary" onClick={() => void watchesQuery.refetch()}>
            {st('research.retry')}
          </Button>
        </div>
      ) : watches.length === 0 ? (
        <EmptyState
          variant="inline"
          icon={<Radar className="h-3.5 w-3.5" />}
          title={st('research.emptyWatches')}
          className="rounded-[12px] bg-[var(--bg-canvas)]/70"
        />
      ) : (
        <div className="@container">
          <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
            {watches.map((watch) => (
              <ResearchWatchItemCard
                key={watch.id}
                watch={watch}
                isRunning={runningWatchId === watch.id || watch.last_status === 'running'}
                readOnly={readOnly}
                onRunNow={(w) => void handleRunNow(w)}
                onToggleEnabled={(w) => void handleToggleEnabled(w)}
                onEdit={(w) => setModalState({ open: true, watch: w })}
              />
            ))}
          </div>
        </div>
      )}

      {digestsQuery.isError ? (
        <div
          data-testid="research-digests-error"
          className="flex flex-col items-center gap-2 rounded-[12px] bg-[var(--danger-bg)]/45 px-4 py-5 text-center"
        >
          <p className="text-xs text-[var(--danger)]">{st('research.digestsError')}</p>
          <Button size="xs" variant="secondary" onClick={() => void digestsQuery.refetch()}>
            {st('research.retry')}
          </Button>
        </div>
      ) : digests.length > 0 ? (
        <div data-testid="research-digests-list" className="space-y-3">
          {digests.map((digest) => (
            <ResearchDigestCard
              key={digest.id}
              digest={digest}
              highlighted={highlightedDigestId === digest.id}
              assetsById={assetsById}
              readOnly={readOnly}
              markingRead={markingDigestId === digest.id}
              sendingToCanvas={sendingDigestId === digest.id}
              onMarkRead={(d) => void handleMarkRead(d)}
              onSendToCanvas={(d) => void handleSendToCanvas(d)}
              onOpenAsset={onOpenAsset}
            />
          ))}
        </div>
      ) : watches.length > 0 ? (
        <p className="text-center text-xs text-[var(--ink-3)]">{st('research.emptyDigests')}</p>
      ) : null}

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
