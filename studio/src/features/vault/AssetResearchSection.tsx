import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Play, Plus } from 'lucide-react'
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
import { useUIStore } from '../../state/ui'
import { ResearchWatchModal } from '../topics/ResearchWatchModal'
import { Fold } from './place/Fold'

export interface AssetResearchSectionProps {
  asset: AssetDTO
  readOnly?: boolean
}

export function AssetResearchSection({ asset, readOnly = false }: AssetResearchSectionProps) {
  const { st } = useM13SpatialT()
  const { t, locale } = useI18n()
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

  const every = (watch: ResearchWatchDTO) => ({ '6h': st('research.schedule6h'), weekly: st('research.scheduleWeekly'), manual: st('research.scheduleManual') }[watch.schedule as string] ?? st('research.scheduleDaily'))
  const zh = locale === 'zh-CN'
  const edit = (watch: ResearchWatchDTO | null) => { setEditingWatch(watch); setModalOpen(true) }

  return (
    <Fold id="watch" title={zh ? '定期看看' : 'Keep an eye on it'} testId="asset-inspector-research" hint={watches[0] && every(watches[0])}>
      {watchesQuery.isError ? (
        <p data-testid="asset-research-error" role="alert" className="weft-panel-none">
          {zh ? '没能读到计划。' : 'Could not load the schedule.'} <button type="button" onClick={() => void watchesQuery.refetch()}>{t('common.refresh')}</button>
        </p>
      ) : !watches.length ? (
        <p className="weft-panel-none">{zh ? '到时间就再读一遍，有变化就告诉你。' : 'Reads it again on a schedule and tells you what changed.'}</p>
      ) : (
        <div className="weft-panel-rows">
          {watches.map((watch) => (
            <div key={watch.id} className="weft-fold-row">
              <button type="button" className="weft-watch" onClick={() => edit(watch)}><b>{watch.name}</b><small>{every(watch)}{watch.unread_count > 0 ? ` · ${st('research.unreadCount', { count: watch.unread_count })}` : ''}</small></button>
              {!readOnly && (
                <button type="button" className="weft-icon-btn" data-size="sm" disabled={runningId === watch.id} data-testid={`asset-watch-run-${watch.id}`} aria-label={st('research.runNow')} title={st('research.runNow')} onClick={() => void handleRunNow(watch)}>
                  {runningId === watch.id ? <Loader2 size={14} className="animate-spin" /> : <Play size={13} strokeWidth={2} />}
                </button>
              )}
            </div>
          ))}
          {latestDigest && <p className="weft-watch-news"><b>{latestDigest.title}</b>{latestDigest.diff_highlights?.[0] || latestDigest.summary_md}</p>}
        </div>
      )}
      {!readOnly && !watchesQuery.isError && <button type="button" className="weft-tool" data-testid="asset-inspector-start-watch" onClick={() => edit(null)}><Plus size={14} strokeWidth={2} aria-hidden="true" />{st('research.inspectorStartBtn')}</button>}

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
    </Fold>
  )
}
