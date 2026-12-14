import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Loader2, Play, Plus, Radar } from 'lucide-react'
import {
  listResearchDigests,
  listResearchWatches,
  researchQueryKeys,
  runResearchWatch,
  type ResearchWatchDTO,
} from '../../api/endpoints/research'
import type { AssetDTO } from '../../api/types.gen'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/m18CraftCopy'
import { useUIStore } from '../../state/ui'
import { ResearchWatchModal } from '../topics/ResearchWatchModal'

export interface AssetResearchSectionProps {
  asset: AssetDTO
  readOnly?: boolean
}

export function AssetResearchSection({ asset, readOnly = false }: AssetResearchSectionProps) {
  const { st } = useM13SpatialT()
  const { t } = useI18n()
  const ct = useCraftT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingWatch, setEditingWatch] = useState<ResearchWatchDTO | null>(null)
  const [runningId, setRunningId] = useState<string | null>(null)

  const eligible =
    Boolean(asset.source_url) || asset.source_type === 'web' || asset.stage === 'spark'

  const watchesQuery = useQuery({
    queryKey: researchQueryKeys.watches({ target_kind: 'asset', target_id: asset.id }),
    queryFn: ({ signal }) =>
      listResearchWatches({ target_kind: 'asset', target_id: asset.id }, signal),
    enabled: eligible,
    staleTime: 20_000,
    retry: false,
  })

  const digestsQuery = useQuery({
    queryKey: researchQueryKeys.digests({ target_kind: 'asset', target_id: asset.id, limit: 2 }),
    queryFn: ({ signal }) =>
      listResearchDigests({ target_kind: 'asset', target_id: asset.id, limit: 2 }, signal),
    enabled: eligible && (watchesQuery.data?.watches.length ?? 0) > 0,
    staleTime: 20_000,
    retry: false,
  })

  if (!eligible) return null

  const watches = watchesQuery.data?.watches ?? []
  const latestDigest = digestsQuery.data?.digests?.[0]

  const handleRunNow = async (watch: ResearchWatchDTO) => {
    if (readOnly || runningId) return
    setRunningId(watch.id)
    try {
      await runResearchWatch(watch.id, { force: true })
      void qc.invalidateQueries({ queryKey: researchQueryKeys.watchesAll })
      void qc.invalidateQueries({ queryKey: researchQueryKeys.digestsAll })
      pushToast({ tone: 'success', title: st('research.ranToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setRunningId(null)
    }
  }

  return (
    <section
      data-testid="asset-inspector-research"
      className="space-y-2 border-b border-[var(--line)] py-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
          <Radar className="h-3 w-3 text-[var(--signal)]" />
          <span>{st('research.inspectorSectionTitle')}</span>
        </span>
        {!readOnly && (
          <button
            type="button"
            data-testid="asset-inspector-start-watch"
            onClick={() => {
              setEditingWatch(null)
              setModalOpen(true)
            }}
            className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:bg-[var(--signal-bg)] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>{st('research.inspectorStartBtn')}</span>
          </button>
        )}
      </div>

      {watches.length > 0 ? (
        <div className="space-y-1.5">
          {watches.map((w) => (
            <div
              key={w.id}
              className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5"
            >
              <button
                type="button"
                onClick={() => {
                  setEditingWatch(w)
                  setModalOpen(true)
                }}
                className="min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="truncate text-[11px] font-medium text-[var(--ink)]">{w.name}</div>
                <div className="text-[10px] text-[var(--ink-3)]">
                  {w.schedule === '6h'
                    ? st('research.schedule6h')
                    : w.schedule === 'weekly'
                      ? st('research.scheduleWeekly')
                      : w.schedule === 'manual'
                        ? st('research.scheduleManual')
                        : st('research.scheduleDaily')}
                  {w.unread_count > 0
                    ? ` · ${st('research.unreadCount', { count: w.unread_count })}`
                    : ''}
                </div>
              </button>
              {!readOnly && (
                <button
                  type="button"
                  disabled={runningId === w.id}
                  data-testid={`asset-watch-run-${w.id}`}
                  onClick={() => void handleRunNow(w)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] disabled:opacity-45 cursor-pointer"
                >
                  {runningId === w.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                  <span>{st('research.runNow')}</span>
                </button>
              )}
            </div>
          ))}

          {latestDigest && (
            <div className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-[10.5px]">
              <div className="truncate font-medium text-[var(--ink)]">{latestDigest.title}</div>
              <p className="mt-0.5 line-clamp-2 leading-relaxed text-[var(--ink-2)]">
                {latestDigest.diff_highlights?.[0] || latestDigest.summary_md}
              </p>
            </div>
          )}
        </div>
      ) : watchesQuery.isError ? (
        <div
          data-testid="asset-research-error"
          role="alert"
          className="flex items-center gap-2 text-[10.5px] text-[var(--danger)]"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{ct('errorBody')}</span>
          <button
            type="button"
            className="font-medium underline underline-offset-2 cursor-pointer"
            onClick={() => void watchesQuery.refetch()}
          >
            {ct('retry')}
          </button>
        </div>
      ) : (
        <p className="text-[10.5px] leading-relaxed text-[var(--ink-3)]">
          {st('research.panelSubtitle')}
        </p>
      )}

      {modalOpen && (
        <ResearchWatchModal
          key={editingWatch ? editingWatch.id : `new-asset-watch-${asset.id}`}
          open={modalOpen}
          targetKind="asset"
          targetId={asset.id}
          defaultName={asset.title || asset.id}
          defaultUrls={asset.source_url ? [asset.source_url] : []}
          watch={editingWatch}
          readOnly={readOnly}
          onClose={() => {
            setModalOpen(false)
            setEditingWatch(null)
          }}
        />
      )}
    </section>
  )
}
