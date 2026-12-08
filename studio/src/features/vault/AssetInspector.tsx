import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Sparkles } from 'lucide-react'
import {
  listTranslations,
  translationQueryKeys,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import {
  autoTagAsset,
  deleteAsset,
  formatTagLabel,
  getAsset,
  patchAsset,
  summarizeAsset,
} from '../../api/endpoints/vault'
import type { AssetDTO, AssetStage, QAStatus } from '../../api/types.gen'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { AssetTranslationFields } from '../../components/translation/AssetTranslationFields'
import { BilingualBar, type BilingualViewMode } from '../../components/translation/BilingualBar'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetInspectorHeader } from './AssetInspectorHeader'
import { AssetInspectorTags } from './AssetInspectorTags'
import { AssetResearchSection } from './AssetResearchSection'
import { AssetSimilarSection } from './AssetSimilarSection'

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']

interface AssetInspectorProps {
  assetId: string | null
  initialAsset?: AssetDTO
  readOnly?: boolean
  onOpenLightbox?: (asset: AssetDTO) => void
  onFilterByTag?: (tag: string) => void
  onFilterByColor?: (hex: string) => void
  onSelectAsset?: (assetId: string) => void
  onDeleted?: (assetId: string) => void
  onUpdated?: (asset: AssetDTO) => void
}

export function AssetInspector({
  assetId,
  initialAsset,
  readOnly = false,
  onOpenLightbox,
  onFilterByTag,
  onFilterByColor,
  onSelectAsset,
  onDeleted,
  onUpdated,
}: AssetInspectorProps) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const noteTextareaRef = useRef<HTMLTextAreaElement>(null)
  const mentionOpenRef = useRef(false)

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
  const assetKey = asset ? `${asset.id}:${asset.revision}` : ''
  const translations = useMemo(() => translationsQuery.data?.items ?? [], [translationsQuery.data?.items])

  const [bilingualView, setBilingualView] = useState<BilingualViewMode>('original')
  const [draftState, setDraftState] = useState({
    key: '',
    title: '',
    summary: '',
    note: '',
    suggested: [] as string[],
    confirmDel: false,
  })
  const [busyAi, setBusyAi] = useState(false)

  const activeDraft =
    draftState.key === assetKey
      ? draftState
      : {
          key: assetKey,
          title: asset?.title ?? '',
          summary: asset?.summary ?? '',
          note: asset?.note ?? '',
          suggested: [] as string[],
          confirmDel: false,
        }

  const tagLabels = useMemo(() => (asset?.tags ?? []).map(formatTagLabel), [asset?.tags])

  if (!assetId || !asset) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs leading-relaxed text-[var(--ink-3)]">
        {t('inspector.empty')}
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

  const savePatch = async (patch: Parameters<typeof patchAsset>[1]) => {
    if (readOnly) return
    try {
      const next = await patchAsset(asset.id, patch, asset.etag)
      syncUpdated(next)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleAutoTag = async () => {
    if (readOnly || busyAi) return
    setBusyAi(true)
    try {
      const res = await autoTagAsset(asset.id, { apply: false })
      const novel = res.suggested_tags.filter((tg) => !tagLabels.includes(tg))
      setDraftState({ ...activeDraft, suggested: novel })
      if (novel.length === 0) pushToast({ tone: 'info', title: t('common.saved') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusyAi(false)
    }
  }

  const handleSummarize = async () => {
    if (readOnly || busyAi) return
    setBusyAi(true)
    try {
      const res = await summarizeAsset(asset.id, { apply: true })
      setDraftState({ ...activeDraft, summary: res.summary })
      if (res.asset) syncUpdated(res.asset)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusyAi(false)
    }
  }

  const handleDelete = async () => {
    if (readOnly) return
    if (!activeDraft.confirmDel) {
      setDraftState({ ...activeDraft, confirmDel: true })
      return
    }
    try {
      await deleteAsset(asset.id, asset.etag)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      onDeleted?.(asset.id)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const activeLocaleView: TranslationLocale | null =
    bilingualView === 'zh-CN' || bilingualView === 'en' ? bilingualView : null
  const activeTranslation = activeLocaleView
    ? translations.find((item) => item.locale === activeLocaleView)
    : undefined

  const sourceLabel = (() => {
    const key = `source.${asset.source_type}` as 'source.local'
    const translated = t(key)
    return translated !== key ? translated : asset.source_type
  })()

  return (
    <div data-testid="asset-inspector-details" className="h-full overflow-y-auto p-3.5 text-xs">
      <AssetInspectorHeader
        asset={asset}
        titleDraft={activeDraft.title}
        readOnly={readOnly}
        confirmDel={activeDraft.confirmDel}
        onTitleChange={(val) => setDraftState({ ...activeDraft, title: val })}
        onTitleCommit={() => {
          if (activeDraft.title.trim() && activeDraft.title !== asset.title) {
            void savePatch({ title: activeDraft.title.trim() })
          }
        }}
        onRate={(rating) => void savePatch({ rating })}
        onOpenLightbox={onOpenLightbox}
        onFilterByColor={onFilterByColor}
        onDelete={() => void handleDelete()}
      />

      {/* Stage & Review */}
      <section className="border-b border-[var(--line)] py-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
            {t('inspector.stage')}
          </span>
          <CustomSelect
            value={asset.qa_status}
            disabled={readOnly}
            onChange={(v) => void savePatch({ qa_status: v as QAStatus })}
            variant="compact"
            className="w-24"
            ariaLabel={t('inspector.qaStatus')}
            options={[
              { value: 'approved', label: t('inspector.qaApproved') },
              { value: 'pending', label: t('inspector.qaPending') },
              { value: 'rejected', label: t('inspector.qaRejected') },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {STAGES.map((st) => (
            <button
              key={st}
              type="button"
              disabled={readOnly}
              onClick={() => void savePatch({ stage: st })}
              className={`rounded-[5px] border px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
                asset.stage === st
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)] font-medium'
                  : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {t(`stage.${st}` as const)}
            </button>
          ))}
        </div>
      </section>

      <AssetInspectorTags
        assetId={asset.id}
        tagLabels={tagLabels}
        suggestedTags={activeDraft.suggested}
        readOnly={readOnly}
        busyAi={busyAi}
        onFilterByTag={onFilterByTag}
        onUpdateTags={(tags) => savePatch({ tags })}
        onAutoTag={handleAutoTag}
        onDismissSuggestion={(tg) =>
          setDraftState({ ...activeDraft, suggested: activeDraft.suggested.filter((x) => x !== tg) })
        }
        onApplyAllSuggestions={async () => {
          await savePatch({ tags: [...new Set([...tagLabels, ...activeDraft.suggested])] })
          setDraftState({ ...activeDraft, suggested: [] })
        }}
      />

      {/* Bilingual Version Switcher + Summary & Notes */}
      <section className="space-y-2 border-b border-[var(--line)] py-3">
        <BilingualBar
          entityType="asset"
          entityId={asset.id}
          activeView={bilingualView}
          onChangeView={setBilingualView}
          translations={translations}
          readOnly={readOnly}
          compact
          allowBilingualSplit={false}
        />

        {activeLocaleView ? (
          <AssetTranslationFields
            assetId={asset.id}
            targetLocale={activeLocaleView}
            translation={activeTranslation}
            readOnly={readOnly}
          />
        ) : (
          <>
            <div className="flex items-center justify-between pt-1">
              <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
                {t('inspector.summary')}
              </span>
              {!readOnly && (
                <button
                  type="button"
                  disabled={busyAi}
                  onClick={() => void handleSummarize()}
                  className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:bg-[var(--signal-bg)] cursor-pointer disabled:opacity-40"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{t('inspector.summarize')}</span>
                </button>
              )}
            </div>
            <textarea
              rows={2}
              disabled={readOnly}
              value={activeDraft.summary}
              onChange={(e) => setDraftState({ ...activeDraft, summary: e.target.value })}
              onBlur={() => {
                if (activeDraft.summary !== (asset.summary ?? '')) {
                  void savePatch({ summary: activeDraft.summary })
                }
              }}
              placeholder={t('inspector.summaryPlaceholder')}
              className="w-full resize-none rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-[11px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
                {t('inspector.notes')}
              </span>
              {!readOnly && (
                <span className="truncate text-[10px] text-[var(--ink-3)]">
                  {mbt('inspector.mentionHint')}
                </span>
              )}
            </div>
            <textarea
              ref={noteTextareaRef}
              data-testid="asset-inspector-note-textarea"
              rows={3}
              disabled={readOnly}
              value={activeDraft.note}
              onChange={(e) => setDraftState({ ...activeDraft, note: e.target.value })}
              onBlur={() => {
                if (!mentionOpenRef.current && activeDraft.note !== (asset.note ?? '')) {
                  void savePatch({ note: activeDraft.note })
                }
              }}
              placeholder={t('inspector.notePlaceholder')}
              className="w-full resize-none rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-[11px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
            <MarkdownMentionPopover
              textareaRef={noteTextareaRef}
              value={activeDraft.note}
              onChange={(nextNote) => setDraftState({ ...activeDraft, note: nextNote })}
              enableSlash={false}
              disabled={readOnly}
              onOpenChange={(open) => {
                mentionOpenRef.current = open
              }}
            />
          </>
        )}
      </section>

      {/* Autonomous Scheduled Research Watch (for URL & Spark assets) */}
      <AssetResearchSection asset={asset} readOnly={readOnly} />

      {/* Perceptual & Tag Visual Similarity */}
      <AssetSimilarSection
        assetId={asset.id}
        onSelectAsset={(id) => (onSelectAsset ? onSelectAsset(id) : setSelectedAssetId(id))}
      />

      {/* Source & Timestamps */}
      <section className="space-y-1.5 pt-3 text-[11px] text-[var(--ink-2)]">
        {asset.source_url && (
          <button
            type="button"
            onClick={() => void host.openExternal(asset.source_url!)}
            className="flex w-full items-center gap-1.5 truncate text-left text-[var(--signal)] hover:underline cursor-pointer"
          >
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
