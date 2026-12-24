import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { isWeftAPIError } from '../../api/client'
import { listTranslations, translationQueryKeys } from '../../api/endpoints/translate'
import { autoTagAsset, deleteAsset, formatTagLabel, getAsset, patchAsset, refreshAssetUrl, summarizeAsset } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO, AssetRegionDTO, AssetRights, AssetStage, QAStatus } from '../../api/types.gen'
import { CustomSelect } from '../../components/ui/CustomSelect'
import type { BilingualViewMode } from '../../components/translation/BilingualBar'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useNextLook } from '../../look/nextLook'
import { useUIStore } from '../../state/ui'
import { AssetDecisionSection } from '../ai/DecisionLensControls'
import { upsertDecisionSectionInNote } from '../ai/decisionModels'
import { AssetInspectorHeader } from './AssetInspectorHeader'
import { AssetInspectorSpecCard } from './AssetInspectorSpecCard'
import { PropertyCard } from './objects/InspectorParts'
import { AssetInspectorTags } from './AssetInspectorTags'
import { AssetResearchSection } from './AssetResearchSection'
import { AssetSimilarSection } from './AssetSimilarSection'
import { InspectorNotesSection } from './InspectorNotesSection'
import { AssetRegionsSection } from './media/AssetRegionsSection'
import { useAssetInspectorDraft } from './useAssetInspectorDraft'

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']

interface AssetInspectorProps {
  assetId: string | null
  initialAsset?: AssetDTO
  readOnly?: boolean
  activeRegionId?: string | null
  onFocusRegion?: (region: AssetRegionDTO) => void
  onEnterRegionMode?: () => void
  onAfterMentionRegion?: () => void
  onOpenLightbox?: (asset: AssetDTO) => void
  onFilterByTag?: (tag: string) => void
  onFilterByColor?: (hex: string) => void
  onSelectAsset?: (assetId: string) => void
  onDeleted?: (assetId: string) => void
  onUpdated?: (asset: AssetDTO) => void
}

export function AssetInspector({
  assetId, initialAsset, readOnly = false, activeRegionId,
  onFocusRegion, onEnterRegionMode, onAfterMentionRegion,
  onOpenLightbox, onFilterByTag, onFilterByColor, onSelectAsset, onDeleted, onUpdated,
}: AssetInspectorProps) {
  const { t } = useI18n()
  const next = useNextLook()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const [bilingualView, setBilingualView] = useState<BilingualViewMode>('original')
  const [busyAi, setBusyAi] = useState(false)

  const assetQuery = useQuery({
    queryKey: queryKeys.vaultAsset(assetId ?? ''),
    queryFn: ({ signal }) => getAsset(assetId!, signal),
    enabled: Boolean(assetId),
    initialData: initialAsset?.id === assetId ? initialAsset : undefined,
  })

  const translationsQuery = useQuery({
    queryKey: translationQueryKeys.entity('asset', assetId ?? ''),
    queryFn: ({ signal }) => listTranslations('asset', assetId!, signal),
    enabled: Boolean(assetId),
    retry: false,
    staleTime: 20_000,
  })

  const asset = assetQuery.data ?? (initialAsset?.id === assetId ? initialAsset : undefined)
  const translations = useMemo(() => translationsQuery.data?.items ?? [], [translationsQuery.data?.items])
  const { activeDraft, patch } = useAssetInspectorDraft(asset)
  const tagLabels = useMemo(() => (asset?.tags ?? []).map(formatTagLabel), [asset?.tags])

  if (!assetId || !asset) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs leading-relaxed text-[var(--ink-2)]">
        {!assetId ? t('inspector.empty') : assetQuery.isError ? (
          <button type="button" className="cursor-pointer text-[var(--signal)] hover:underline" onClick={() => void assetQuery.refetch()}>
            {t('nav.retryData')}
          </button>
        ) : <span role="status">{t('common.loading')}</span>}
      </div>
    )
  }

  const syncUpdated = (next: AssetDTO) => {
    qc.setQueryData(queryKeys.vaultAsset(next.id), next)
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
    void qc.invalidateQueries({ queryKey: translationQueryKeys.entity('asset', next.id) })
    onUpdated?.(next)
  }

  const reportError = (err?: unknown) =>
    pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })

  const savePatch = async (req: Parameters<typeof patchAsset>[1]) => {
    if (readOnly) return undefined
    try {
      const next = await patchAsset(asset.id, req, asset.etag)
      syncUpdated(next)
      return next
    } catch (err) {
      if (isWeftAPIError(err) && (err.status === 409 || err.status === 412)) {
        try {
          const fresh = await getAsset(asset.id)
          const retried = await patchAsset(asset.id, req, fresh.etag ?? err.currentETag)
          syncUpdated(retried)
          return retried
        } catch (retryErr) {
          reportError(retryErr)
          return undefined
        }
      }
      reportError(err)
      return undefined
    }
  }

  const handleAutoTag = async () => {
    if (readOnly || busyAi) return
    setBusyAi(true)
    try {
      const res = await autoTagAsset(asset.id, { apply: false })
      const novel = res.suggested_tags.filter((tg) => !tagLabels.includes(tg))
      patch({ ...activeDraft, suggested: novel })
      if (novel.length === 0) pushToast({ tone: 'info', title: t('common.saved') })
    } catch (err) {
      reportError(err)
    } finally {
      setBusyAi(false)
    }
  }

  const handleSummarize = async () => {
    if (readOnly || busyAi) return
    setBusyAi(true)
    try {
      const res = await summarizeAsset(asset.id, { apply: true })
      patch({ ...activeDraft, summary: res.summary })
      if (res.asset) syncUpdated(res.asset)
    } catch (err) {
      reportError(err)
    } finally {
      setBusyAi(false)
    }
  }

  const handleRefreshUrl = async () => {
    if (readOnly || busyAi || !asset.source_url) return
    setBusyAi(true)
    try {
      const res = await refreshAssetUrl(asset.id)
      if (res.asset) {
        patch({ ...activeDraft, title: res.asset.title, summary: res.asset.summary ?? '' })
        syncUpdated(res.asset)
      }
      pushToast({
        tone: res.fetched ? 'success' : 'warning',
        title: res.fetched ? t('inspector.refreshUrlDone') : t('inspector.refreshUrlOffline'),
        description: res.fetch_note || undefined,
      })
    } catch (err) {
      reportError(err)
    } finally {
      setBusyAi(false)
    }
  }

  const handleDelete = async () => {
    if (readOnly) return
    if (!activeDraft.confirmDel) {
      patch({ confirmDel: true })
      return
    }
    try {
      await deleteAsset(asset.id, asset.etag)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      onDeleted?.(asset.id)
    } catch (err) {
      reportError(err)
    }
  }

  const sourceLabel = (() => {
    const key = `source.${asset.source_type}` as 'source.local'
    const translated = t(key)
    return translated !== key ? translated : asset.source_type
  })()

  return (
    <div data-testid="asset-inspector-details" className="@container h-full overflow-y-auto p-3.5 text-xs text-[var(--ink)]">
      <AssetInspectorHeader key={asset.id}
        asset={asset} titleDraft={activeDraft.title} readOnly={readOnly} confirmDel={activeDraft.confirmDel}
        onTitleChange={(val) => patch({ title: val })}
        onTitleCommit={() => {
          if (activeDraft.title.trim() && activeDraft.title !== asset.title) void savePatch({ title: activeDraft.title.trim() })
        }}
        onRate={(rating) => void savePatch({ rating })}
        onOpenLightbox={onOpenLightbox} onFilterByColor={onFilterByColor} onDelete={() => void handleDelete()}
      />

      {next ? <PropertyCard asset={asset} /> : <AssetInspectorSpecCard asset={asset} />}

      <AssetRegionsSection
        asset={asset} readOnly={readOnly} activeRegionId={activeRegionId}
        onFocusRegion={onFocusRegion} onEnterRegionMode={onEnterRegionMode}
        onOpenLightbox={onOpenLightbox} onAfterMentionRegion={onAfterMentionRegion}
      />

      {/* Stage & Review */}
      <section className="border-b border-[var(--line)] py-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--ink-2)]">{t('inspector.stage')}</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {STAGES.map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={asset.stage === st}
              disabled={readOnly}
              onClick={() => void savePatch({ stage: st })}
              className={`min-h-7 grow cursor-pointer rounded-[5px] px-1.5 py-1 text-[11px] disabled:opacity-40 ${
                asset.stage === st
                  ? 'bg-[var(--signal)] font-medium text-[var(--signal-fg)]'
                  : 'bg-[var(--bg-well)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {t(`stage.${st}` as const)}
            </button>
          ))}
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--ink-2)]">{t('inspector.qaStatus')}</span>
          <CustomSelect
            value={asset.qa_status} disabled={readOnly}
            onChange={(v) => void savePatch({ qa_status: v as QAStatus })}
            variant="compact" className="w-36" ariaLabel={t('inspector.qaStatus')}
            options={[
              { value: 'approved', label: t('inspector.qaApproved') },
              { value: 'pending', label: t('inspector.qaPending') },
              { value: 'rejected', label: t('inspector.qaRejected') },
            ]}
          />
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--ink-2)]">{t('inspector.rightsLabel')}</span>
          <CustomSelect
            value={asset.rights} disabled={readOnly}
            onChange={(v) => void savePatch({ rights: v as AssetRights })}
            variant="compact" className="w-36" ariaLabel={t('inspector.rightsLabel')}
            options={[
              { value: 'user-private', label: t('inspector.rightsPrivate') },
              { value: 'internal', label: t('inspector.rightsInternal') },
              { value: 'public-eval', label: t('inspector.rightsPublicEval') },
              { value: 'licensed', label: t('inspector.rightsLicensed') },
            ]}
          />
        </div>
      </section>

      <AssetInspectorTags
        assetId={asset.id}
        collectionIds={asset.collection_ids}
        tagLabels={tagLabels}
        suggestedTags={activeDraft.suggested}
        readOnly={readOnly}
        busyAi={busyAi}
        onFilterByTag={onFilterByTag}
        onUpdateTags={async (tags) => {
          return Boolean(await savePatch({ tags }))
        }}
        onAutoTag={handleAutoTag}
        onDismissSuggestion={(tg) => patch({ suggested: activeDraft.suggested.filter((x) => x !== tg) })}
        onApplyAllSuggestions={async () => {
          const next = await savePatch({ tags: [...new Set([...tagLabels, ...activeDraft.suggested])] })
          if (next) patch({ suggested: [] })
        }}
      />

      <InspectorNotesSection
        asset={asset}
        readOnly={readOnly}
        busyAi={busyAi}
        translations={translations}
        translationsUnavailable={translationsQuery.isError}
        onRetryTranslations={() => void translationsQuery.refetch()}
        bilingualView={bilingualView}
        onBilingualView={setBilingualView}
        summaryDraft={activeDraft.summary}
        onSummaryDraft={(value) => patch({ summary: value })}
        onSummaryCommit={(value) => {
          if (value !== (asset.summary ?? '')) void savePatch({ summary: value })
        }}
        noteDraft={activeDraft.note}
        onNoteDraft={(value) => patch({ note: value })}
        onNoteCommit={(value) => {
          if (value !== (asset.note ?? '')) void savePatch({ note: value })
        }}
        onSummarize={() => void handleSummarize()}
        onRefreshUrl={asset.source_url ? () => void handleRefreshUrl() : undefined}
      />

      <AssetDecisionSection
        asset={asset}
        readOnly={readOnly}
        onApplySuggestions={async (nextTags, nextStage) => {
          const next = await savePatch({ tags: [...new Set([...tagLabels, ...nextTags])], stage: nextStage })
          if (next) pushToast({ tone: 'success', title: t('common.applied') })
        }}
        onApplyDecision={async ({ tags: nextTags, stage: nextStage, rating, summaryMarkdown }) => {
          const note = upsertDecisionSectionInNote(activeDraft.note || asset.note, summaryMarkdown)
          const next = await savePatch({ tags: [...new Set([...tagLabels, ...nextTags])], stage: nextStage, rating, note })
          if (next) { patch({ note }); pushToast({ tone: 'success', title: t('common.applied') }) }
        }}
      />
      <AssetResearchSection asset={asset} readOnly={readOnly} />
      <AssetSimilarSection assetId={asset.id} currentAsset={asset} readOnly={readOnly} onSelectAsset={(id) => (onSelectAsset ? onSelectAsset(id) : setSelectedAssetId(id))} onSyncedTags={syncUpdated} />

      {/* Source & Timestamps */}
      <section className="space-y-1.5 pt-3 text-[11px] text-[var(--ink-2)]">
        {asset.source_url && (
          <button type="button" onClick={() => void host.openExternal(asset.source_url!).catch(reportError)}
            className="flex w-full cursor-pointer items-center gap-1.5 truncate text-left text-[var(--signal)] hover:underline">
            <ExternalLink className="h-3 w-3 shrink-0" />
            <span className="truncate">{asset.source_url}</span>
          </button>
        )}
        <div className="flex items-center justify-between">
          <span className="text-[var(--ink-3)]">{t('inspector.source')}</span>
          <span className="text-[11px] text-[var(--ink-2)]">{sourceLabel}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--ink-3)]">{t('inspector.added')}</span>
          <span className="font-mono text-[10px] tabular-nums">{(asset.created_at ?? '').slice(0, 10)}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--ink-3)]">{t('inspector.updated')}</span>
          <span className="font-mono text-[10px] tabular-nums">{(asset.updated_at ?? '').slice(0, 10)}</span>
        </div>
      </section>
    </div>
  )
}
