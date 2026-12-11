import { useCallback, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, RefreshCw, Sparkles } from 'lucide-react'
import {
  applyTagClassify,
  autoClassifyTags,
  type AssetTagSuggestionDTO,
  type TagApplyClassifyRequest,
  type TagGroupSuggestionDTO,
  type TagMergeSuggestionDTO,
} from '../../api/endpoints/tags'
import { buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18nStore } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetSection, GroupSection, MergeSection, type TagsAiT } from './TagAutoClassifySections'
import { useTagsAiT } from './tagsAiCopy'

export interface TagAutoClassifyDrawerProps {
  open: boolean
  onClose: () => void
}

// Stable empty fallbacks keep memoized selectors from churning while loading.
const NO_GROUPS: TagGroupSuggestionDTO[] = []
const NO_MERGES: TagMergeSuggestionDTO[] = []
const NO_ASSETS: AssetTagSuggestionDTO[] = []

/**
 * Per-id user overrides on top of the "everything selected by default" rule.
 * Selection is derived (`overrides[id] ?? true`) instead of being copied from
 * the query into state, so there is no effect, no cascading render, and a
 * re-analyze or reopen starts from a clean "all selected".
 */
type Overrides = Record<string, boolean>
const EMPTY_OVERRIDES: Overrides = {}

const kindLabelOf = (t: TagsAiT, kind: string) => {
  switch (kind) {
    case 'case':
      return t('tagsAi.kindCase')
    case 'plural':
      return t('tagsAi.kindPlural')
    case 'separator':
      return t('tagsAi.kindSeparator')
    case 'prefix':
      return t('tagsAi.kindPrefix')
    case 'synonym':
      return t('tagsAi.kindSynonym')
    default:
      return t('tagsAi.kindOther')
  }
}

/**
 * AI auto-classify drawer (M19 §3.4). On open it calls
 * `POST /api/v1/tags:auto-classify` and renders three individually selectable
 * proposal sections; "Apply selected" posts the chosen subset to
 * `POST /api/v1/tags:apply-classify`, invalidates tag/asset queries, toasts,
 * arms the undo banner with the returned change_id and closes.
 */
export function TagAutoClassifyDrawer({ open, onClose }: TagAutoClassifyDrawerProps) {
  const t = useTagsAiT()
  const locale = useI18nStore((s) => s.locale)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const [attempt, setAttempt] = useState(0)
  const [overrides, setOverrides] = useState<Overrides>(EMPTY_OVERRIDES)
  const [applying, setApplying] = useState(false)

  const query = useQuery({
    queryKey: [...queryKeys.tags, 'auto-classify', attempt, locale],
    queryFn: ({ signal }) => autoClassifyTags({ locale }, signal),
    enabled: open,
    staleTime: 0,
  })
  const data = query.data
  const isRefreshing = query.isFetching && !query.isLoading

  const groups = useMemo<TagGroupSuggestionDTO[]>(() => data?.proposed_groups ?? NO_GROUPS, [data])
  const merges = useMemo<TagMergeSuggestionDTO[]>(() => data?.proposed_merges ?? NO_MERGES, [data])
  const assets = useMemo<AssetTagSuggestionDTO[]>(
    () => data?.proposed_asset_tags ?? NO_ASSETS,
    [data],
  )

  const isChecked = useCallback((id: string) => overrides[id] ?? true, [overrides])
  const toggle = useCallback((id: string) => {
    setOverrides((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }))
  }, [])
  const toggleAll = useCallback((ids: string[], allSelected: boolean) => {
    setOverrides((prev) => {
      const next = { ...prev }
      for (const id of ids) next[id] = !allSelected
      return next
    })
  }, [])
  const reanalyze = () => {
    setOverrides(EMPTY_OVERRIDES)
    setAttempt((n) => n + 1)
  }

  const selGroups = useMemo(() => groups.filter((g) => isChecked(g.id)), [groups, isChecked])
  const selMerges = useMemo(() => merges.filter((m) => isChecked(m.id)), [merges, isChecked])
  const selAssets = useMemo(() => assets.filter((a) => isChecked(a.id)), [assets, isChecked])
  const groupIds = useMemo(() => groups.map((g) => g.id), [groups])
  const mergeIds = useMemo(() => merges.map((m) => m.id), [merges])
  const assetIds = useMemo(() => assets.map((a) => a.id), [assets])

  const selectedCount = selGroups.length + selMerges.length + selAssets.length
  const hasAnything = groups.length + merges.length + assets.length > 0
  const isEmpty = query.isSuccess && !hasAnything

  const resetAndClose = useCallback(() => {
    setOverrides(EMPTY_OVERRIDES)
    setApplying(false)
    onClose()
  }, [onClose])

  const close = () => {
    if (applying) return
    resetAndClose()
  }

  const apply = async () => {
    if (selectedCount === 0 || applying) return
    const body: TagApplyClassifyRequest = {}
    if (selGroups.length > 0) {
      body.groups = selGroups.map((g) => ({ name: g.name, color: g.color, tag_keys: g.tag_keys }))
    }
    if (selMerges.length > 0) {
      body.merges = selMerges.map((m) => ({ sources: m.sources, target: m.target }))
    }
    if (selAssets.length > 0) {
      body.asset_tags = selAssets.map((a) => ({ asset_id: a.asset_id, tags: a.tags }))
    }
    setApplying(true)
    try {
      const res = await applyTagClassify(body)
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      const counts = {
        groups: res.applied.groups,
        merges: res.applied.merges,
        assets: res.applied.tagged_assets,
      }
      const toastBody = t('tagsAi.toastBody', counts)
      pushToast({
        tone: 'success',
        title: t('tagsAi.toastTitle'),
        description:
          toastBody +
          (res.warnings.length > 0
            ? ` · ${t('tagsAi.toastWarnings', { count: res.warnings.length })}`
            : ''),
      })
      if (res.change_id) {
        setUndoBanner({ changeId: res.change_id, summary: t('tagsAi.undoSummary', counts) })
      }
      resetAndClose()
    } catch (err) {
      pushToast({
        tone: 'error',
        title: t('tagsAi.toastError'),
        description: err instanceof Error ? err.message : undefined,
      })
      setApplying(false)
    }
  }

  const subtitle = data
    ? data.summary.mode === 'live_llm' && data.summary.provider
      ? t('tagsAi.drawerSubtitleLLM', { provider: data.summary.provider })
      : t('tagsAi.drawerSubtitleLocal')
    : undefined

  return (
    <Modal
      open={open}
      onClose={close}
      title={
        <span className="inline-flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-[var(--signal)]" />
          {t('tagsAi.drawerTitle')}
        </span>
      }
      subtitle={subtitle}
      widthClass="max-w-2xl"
    >
      <div data-testid="tag-auto-classify-drawer" className="flex flex-col gap-4">
        {/* Summary chips + re-analyze */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--ink-2)]">
            {data && (
              <>
                <span
                  data-testid="tag-auto-classify-mode"
                  className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-px"
                >
                  {data.summary.mode === 'live_llm' ? t('tagsAi.modeLLM') : t('tagsAi.modeLocal')}
                </span>
                <span className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-px tabular-nums">
                  {t('tagsAi.summaryTags', { count: data.summary.total_tags })}
                </span>
                {data.summary.ungrouped_tags > 0 && (
                  <span className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-px tabular-nums">
                    {t('tagsAi.summaryUngrouped', { count: data.summary.ungrouped_tags })}
                  </span>
                )}
                {data.summary.untagged_assets > 0 && (
                  <span className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-px tabular-nums">
                    {t('tagsAi.summaryUntagged', { count: data.summary.untagged_assets })}
                  </span>
                )}
              </>
            )}
          </div>
          <Button
            size="xs"
            variant="secondary"
            onClick={reanalyze}
            loading={isRefreshing}
            data-testid="tag-auto-classify-reanalyze"
          >
            {!isRefreshing && <RefreshCw className="h-3 w-3" />}
            {t('tagsAi.reanalyze')}
          </Button>
        </div>

        {query.isLoading && (
          <div
            data-testid="tag-auto-classify-skeleton"
            className="flex flex-col gap-4"
            aria-busy="true"
          >
            <span className="sr-only">{t('tagsAi.analyzing')}</span>
            {[
              { key: 'groups', w: 180 },
              { key: 'merges', w: 140 },
              { key: 'assets', w: 160 },
            ].map((s) => (
              <div key={s.key} className="flex flex-col gap-2" aria-hidden="true">
                <Skeleton shape="line" w={s.w} h={12} />
                <Skeleton shape="block" h={72} radius={10} />
              </div>
            ))}
          </div>
        )}

        {query.isError && (
          <div
            role="alert"
            className="flex flex-col items-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-6 text-center"
          >
            <AlertTriangle className="h-4 w-4 text-[var(--warning)]" />
            <p className="text-xs text-[var(--ink-2)]">{t('tagsAi.loadError')}</p>
            <Button size="xs" variant="secondary" onClick={() => void query.refetch()}>
              {t('tagsAi.retry')}
            </Button>
          </div>
        )}

        {isEmpty && (
          <p
            data-testid="tag-auto-classify-empty"
            className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-6 text-center text-xs text-[var(--ink-2)]"
          >
            {t('tagsAi.emptyAll')}
          </p>
        )}

        {groups.length > 0 && (
          <GroupSection
            groups={groups}
            selectedCount={selGroups.length}
            isChecked={isChecked}
            onToggle={toggle}
            onToggleAll={() => toggleAll(groupIds, selGroups.length === groups.length)}
            t={t}
          />
        )}

        {merges.length > 0 && (
          <MergeSection
            merges={merges}
            selectedCount={selMerges.length}
            isChecked={isChecked}
            onToggle={toggle}
            onToggleAll={() => toggleAll(mergeIds, selMerges.length === merges.length)}
            kindLabel={(kind) => kindLabelOf(t, kind)}
            t={t}
          />
        )}

        {assets.length > 0 && (
          <AssetSection
            assets={assets}
            selectedCount={selAssets.length}
            isChecked={isChecked}
            onToggle={toggle}
            onToggleAll={() => toggleAll(assetIds, selAssets.length === assets.length)}
            onOpenAsset={(assetId) => navigate(buildLibraryUrl({ q: '-has:tag', asset: assetId }))}
            t={t}
          />
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          <div className="min-w-0 text-[11px] text-[var(--ink-2)]">
            <p data-testid="tag-auto-classify-selected" className="font-medium text-[var(--ink)]">
              {t('tagsAi.selected', { count: selectedCount })}
            </p>
            <p className="text-[10.5px] text-[var(--ink-3)]">
              {t('tagsAi.selectedBreakdown', {
                groups: selGroups.length,
                merges: selMerges.length,
                assets: selAssets.length,
              })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={close} disabled={applying}>
              {t('tagsAi.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void apply()}
              loading={applying}
              disabled={selectedCount === 0 || daemonReadonly}
              data-testid="tag-auto-classify-apply"
              title={selectedCount === 0 ? t('tagsAi.applyNone') : t('tagsAi.undoHint')}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {applying ? t('tagsAi.applying') : t('tagsAi.apply')}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
