import {ReviewHistory} from '../ai/ReviewHistory'
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy } from 'lucide-react'
import { isWeftAPIError } from '../../api/client'
import { translationQueryKeys } from '../../api/endpoints/translate'
import { autoTagAsset, formatTagLabel, getAsset, patchAsset, refreshAssetUrl, summarizeAsset } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO, AssetRegionDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetDecisionSection } from '../ai/DecisionLensControls'
import { upsertDecisionSectionInNote } from '../ai/decisionModels'
import { LinkResearch } from '../ai/layer/LinkResearch'
import { AssetInspectorHeader } from './AssetInspectorHeader'
import { AssetResearchSection } from './AssetResearchSection'
import { AssetSimilarSection } from './AssetSimilarSection'
import { AssetRegionsSection } from './media/AssetRegionsSection'
import { DocsFold } from './place/DocsFold'
import { Facts } from './place/Facts'
import { fileFacts } from './place/fileFacts'
import { Fold } from './place/Fold'
import { FoldersBlock } from './place/FoldersBlock'
import { NoteBlock } from './place/NoteBlock'
import { SourceBlock } from './place/SourceBlock'
import { StatusFold } from './place/StatusFold'
import { SummaryFold } from './place/SummaryFold'
import { TagsBlock } from './place/TagsBlock'
import { isOwnTag } from './place/tagWords'
import { useTrash } from './trash/useTrash'
import { useAssetInspectorDraft } from './useAssetInspectorDraft'

interface AssetInspectorProps {
  assetId: string | null
  initialAsset?: AssetDTO
  readOnly?: boolean
  /** It stands beside the thing itself, large: neither its picture nor the report about it is needed twice. */
  beside?: boolean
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

/**
 * Everything about one asset. What people look for and change stands on top: the picture, its name, tags, folders, a note, where it is
 * from. The facts follow as plain lines, and what is needed now and then is folded in below.
 */
export function AssetInspector({
  assetId, initialAsset, readOnly = false, beside = false, activeRegionId,
  onFocusRegion, onEnterRegionMode, onAfterMentionRegion,
  onOpenLightbox, onFilterByTag, onFilterByColor, onSelectAsset, onDeleted, onUpdated,
}: AssetInspectorProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const trash = useTrash()
  const [busyAi, setBusyAi] = useState(false)

  const assetQuery = useQuery({
    queryKey: queryKeys.vaultAsset(assetId ?? ''),
    queryFn: ({ signal }) => getAsset(assetId!, signal),
    enabled: Boolean(assetId),
    initialData: initialAsset?.id === assetId ? initialAsset : undefined,
  })
  const asset = assetQuery.data ?? (initialAsset?.id === assetId ? initialAsset : undefined)
  const { activeDraft, patch } = useAssetInspectorDraft(asset)
  const tagLabels = useMemo(() => (asset?.tags ?? []).map(formatTagLabel), [asset?.tags])
  const several = useMemo(() => (asset ? [asset] : []), [asset])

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
    for (const queryKey of [queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.tags, translationQueryKeys.entity('asset', next.id)]) void qc.invalidateQueries({ queryKey })
    onUpdated?.(next)
  }

  const reportError = (err?: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })

  const savePatch = async (req: Parameters<typeof patchAsset>[1]) => {
    if (readOnly) return undefined
    try {
      const next = await patchAsset(asset.id, req, asset.etag)
      syncUpdated(next)
      return next
    } catch (err) {
      if (!isWeftAPIError(err) || (err.status !== 409 && err.status !== 412)) return void reportError(err)
      try {
        const fresh = await getAsset(asset.id)
        const next = await patchAsset(asset.id, req, fresh.etag ?? err.currentETag)
        syncUpdated(next)
        return next
      } catch (again) {
        return void reportError(again)
      }
    }
  }

  const withAi = async (run: () => Promise<void>) => {
    if (readOnly || busyAi) return
    setBusyAi(true)
    try { await run() } catch (err) { reportError(err) } finally { setBusyAi(false) }
  }
  const suggestTags = () => withAi(async () => {
    const res = await autoTagAsset(asset.id, { apply: false })
    const novel = res.suggested_tags.filter((tag) => !tagLabels.includes(tag))
    patch({ suggested: novel })
    if (!novel.length) pushToast({ tone: 'info', title: zh ? '没有新的标签可以建议' : 'No new tags to suggest' })
  })
  const summarize = () => withAi(async () => {
    const res = await summarizeAsset(asset.id, { apply: true })
    patch({ summary: res.summary })
    if (res.asset) syncUpdated(res.asset)
  })
  const refreshUrl = () => withAi(async () => {
    const res = await refreshAssetUrl(asset.id)
    if (res.asset) {
      patch({ title: res.asset.title, summary: res.asset.summary ?? '' })
      syncUpdated(res.asset)
    }
    pushToast({ tone: res.fetched ? 'success' : 'warning', title: res.fetched ? t('inspector.refreshUrlDone') : t('inspector.refreshUrlOffline'), description: res.fetch_note || undefined })
  })
  const discard = async () => {
    if (!readOnly && await trash.put({ asset_ids: [asset.id] }, asset.title)) onDeleted?.(asset.id)
  }

  const sourceKey = `source.${asset.source_type}` as 'source.local'
  const sha = asset.blob?.sha256 || asset.blob_sha256
  const ownWords = tagLabels.filter((label) => !isOwnTag(label)).join(' · ')

  return (
    <div data-testid="asset-inspector-details" className="weft-panel @container">
      <AssetInspectorHeader key={asset.id}
        asset={asset} beside={beside} titleDraft={activeDraft.title} readOnly={readOnly}
        onTitleChange={(title) => patch({ title })}
        onTitleCommit={() => { if (activeDraft.title.trim() && activeDraft.title !== asset.title) void savePatch({ title: activeDraft.title.trim() }) }}
        onRate={(rating) => void savePatch({ rating })}
        onOpenLightbox={onOpenLightbox} onFilterByColor={onFilterByColor} onDelete={() => void discard()}
      />

      {!beside && <LinkResearch key={`research-${asset.id}`} asset={asset} readOnly={readOnly} />}

      <div className="weft-panel-parts">
        <TagsBlock assets={several} readOnly={readOnly} onFilter={onFilterByTag} busy={busyAi} onSuggest={() => void suggestTags()} suggested={activeDraft.suggested}
          onDismiss={(tags) => patch({ suggested: activeDraft.suggested.filter((tag) => !tags.includes(tag)) })} />
        <FoldersBlock assets={several} readOnly={readOnly} />
        <NoteBlock value={activeDraft.note} readOnly={readOnly} onChange={(note) => patch({ note })} onCommit={(note) => { if (note !== (asset.note ?? '')) void savePatch({ note }) }} />
        <SourceBlock asset={asset} readOnly={readOnly} busy={busyAi} onRefresh={() => void refreshUrl()} />
      </div>

      <Facts rows={fileFacts(asset, locale)} />

      <div className="weft-folds" key={`folds-${asset.id}`}>
        <SummaryFold asset={asset} draft={activeDraft.summary} readOnly={readOnly} busy={busyAi} onDraft={(summary) => patch({ summary })}
          onCommit={(summary) => { if (summary !== (asset.summary ?? '')) void savePatch({ summary }) }} onSummarize={() => void summarize()} />
        <StatusFold asset={asset} readOnly={readOnly} onSave={(change) => void savePatch(change)} />
        <AssetRegionsSection asset={asset} readOnly={readOnly} activeRegionId={activeRegionId} onFocusRegion={onFocusRegion} onEnterRegionMode={onEnterRegionMode} onOpenLightbox={onOpenLightbox} onAfterMentionRegion={onAfterMentionRegion} />
        <DocsFold asset={asset} readOnly={readOnly} />
        <AssetDecisionSection
          asset={asset} readOnly={readOnly}
          onApplySuggestions={async (tags, stage) => {
            if (await savePatch({ tags: [...new Set([...tagLabels, ...tags])], stage })) pushToast({ tone: 'success', title: t('common.applied') })
          }}
          onApplyDecision={async ({ tags, stage, rating, summaryMarkdown }) => {
            const note = upsertDecisionSectionInNote(activeDraft.note || asset.note, summaryMarkdown)
            if (await savePatch({ tags: [...new Set([...tagLabels, ...tags])], stage, rating, note })) { patch({ note }); pushToast({ tone: 'success', title: t('common.applied') }) }
          }}
        />
        <AssetResearchSection asset={asset} readOnly={readOnly} />
        <Fold id="origin" title={zh ? '更多信息' : 'More'}>
          <Facts className="weft-facts-tight" rows={[
            [zh ? '收入方式' : 'Came by', t(sourceKey) === sourceKey ? asset.source_type : t(sourceKey)],
            [zh ? '自动标签' : 'Set by Weft', ownWords],
            [zh ? '编号' : 'Id', asset.id],
            ['SHA-256', sha && <button type="button" data-testid="spec-copy-sha-btn" title={zh ? '复制' : 'Copy'} onClick={() => void host.copyText(sha).then(() => pushToast({ tone: 'success', title: t('common.copied') }), reportError)}><code>{sha.slice(0, 8)}…{sha.slice(-6)}</code><Copy size={12} strokeWidth={1.9} aria-hidden="true" /></button>],
          ]} />
        </Fold>
      </div>

        <ReviewHistory target={asset.id}/>
      <AssetSimilarSection assetId={asset.id} currentAsset={asset} readOnly={readOnly} onSelectAsset={(id) => (onSelectAsset ? onSelectAsset(id) : setSelectedAssetId(id))} onSyncedTags={syncUpdated} />
    </div>
  )
}
