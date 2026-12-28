import { useCallback, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  applyTagClassify,
  autoClassifyTags,
  type AssetTagSuggestionDTO,
  type TagApplyClassifyRequest,
  type TagGroupSuggestionDTO,
  type TagMergeSuggestionDTO,
} from '../../api/endpoints/tags'
import { buildLibraryUrl } from '../../app/router'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18nStore } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetSection, GroupSection, MergeSection, type TagsAiT } from './TagAutoClassifySections'
import { TagAutoClassifyFooter } from './TagAutoClassifyFooter'
import { registerClassifyUndo } from './tagClassifyUndo'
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
 * Looks through all tags once and proposes what could be grouped, merged and added. Everything is ticked at first; only what stays
 * ticked is done, and each step of it can be undone.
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
  const [confirming, setConfirming] = useState(false)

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
    setConfirming(false)
    setOverrides((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }))
  }, [])
  const toggleAll = useCallback((ids: string[], allSelected: boolean) => {
    setConfirming(false)
    setOverrides((prev) => {
      const next = { ...prev }
      for (const id of ids) next[id] = !allSelected
      return next
    })
  }, [])
  const reanalyze = () => {
    setConfirming(false)
    setOverrides(EMPTY_OVERRIDES)
    setAttempt((n) => n + 1)
  }

  const selGroups = useMemo(() => groups.filter((g) => isChecked(g.id)), [groups, isChecked])
  const selMerges = useMemo(() => merges.filter((m) => isChecked(m.id)), [merges, isChecked])
  const selAssets = useMemo(() => assets.filter((a) => isChecked(a.id)), [assets, isChecked])

  const selectedCount = selGroups.length + selMerges.length + selAssets.length
  const hasAnything = groups.length + merges.length + assets.length > 0
  const isEmpty = query.isSuccess && !hasAnything

  const resetAndClose = useCallback(() => {
    setOverrides(EMPTY_OVERRIDES)
    setApplying(false)
    setConfirming(false)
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
      // Register each server change in the global undo stack so one ⌘Z reverts the applied
      // group creation / rename / merge / colour change. The server change log is authoritative.
      const changeIds =
        res.change_ids && res.change_ids.length > 0
          ? res.change_ids
          : res.change_id
            ? [res.change_id]
            : []
      registerClassifyUndo(qc, changeIds, t('tagsAi.undoSummary', counts))
      resetAndClose()
    } catch {
      pushToast({
        tone: 'error',
        title: t('tagsAi.toastError'),
      })
      setApplying(false)
    }
  }

  const choosing = { isChecked, onToggle: toggle, onToggleAll: toggleAll, t }
  const subtitle = !data ? undefined : [
    data.summary.untagged_assets > 0 ? t('tagsAi.looked', { tags: data.summary.total_tags, assets: data.summary.untagged_assets }) : t('tagsAi.lookedTags', { tags: data.summary.total_tags }),
    data.summary.mode === 'live_llm' && data.summary.provider ? t('tagsAi.byModel', { provider: data.summary.provider }) : t('tagsAi.byRule'),
  ].join(' ')

  return (
    <Modal open={open} onClose={close} title={t('tagsAi.drawerTitle')} subtitle={subtitle} widthClass="max-w-2xl">
      <div data-testid="tag-auto-classify-drawer">
        <div className="weft-tidy">
          {query.isLoading && (
            <div data-testid="tag-auto-classify-skeleton" role="status" aria-busy="true" aria-label={t('tagsAi.analyzing')} className="grid gap-3 py-3">{[0, 1, 2, 3].map((row) => <Skeleton key={row} shape="block" h={44} />)}</div>
          )}
          {query.isError && (
            <Say tone="bad" role="alert">{t('tagsAi.loadError')} <Button size="xs" onClick={() => void query.refetch()}>{t('tagsAi.retry')}</Button></Say>
          )}
          {isEmpty && <p data-testid="tag-auto-classify-empty" className="weft-part-none">{t('tagsAi.emptyAll')}</p>}
          <GroupSection {...choosing} items={groups} />
          <MergeSection {...choosing} items={merges} kindLabel={(kind) => kindLabelOf(t, kind)} />
          <AssetSection {...choosing} items={assets} onOpenAsset={(assetId) => navigate(buildLibraryUrl({ q: '-has:tag', asset: assetId }))} />
        </div>
        <TagAutoClassifyFooter
          selectedCount={selectedCount}
          groups={selGroups.length}
          merges={selMerges.length}
          assets={selAssets.length}
          confirming={confirming}
          applying={applying}
          readOnly={daemonReadonly}
          analyzing={isRefreshing}
          t={t}
          onReanalyze={reanalyze}
          onCancel={close}
          onStartConfirm={() => setConfirming(true)}
          onBack={() => setConfirming(false)}
          onConfirm={() => void apply()}
        />
      </div>
    </Modal>
  )
}
