import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeftRight, FileText, Music, Sparkles } from 'lucide-react'
import {
  assetSimilarityQueryKey,
  getSimilarAssets,
  type SimilarAssetReason,
} from '../../api/endpoints/assets'
import { formatTagLabel, patchAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n, type TranslatorFn } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useCraftT } from '../../i18n/m18CraftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { resolveAssetMediaKind } from './media/mediaKind'

export interface AssetSimilarSectionProps {
  assetId: string
  currentAsset?: AssetDTO
  readOnly?: boolean
  onSelectAsset: (assetId: string) => void
  onSyncedTags?: (next: AssetDTO) => void
}

function formatSizeDelta(a?: number, b?: number): string {
  if (!a || !b) return '—'
  const delta = b - a
  if (delta === 0) return '0 B'
  const sign = delta > 0 ? '+' : '-'
  const abs = Math.abs(delta)
  if (abs < 1024) return `${sign}${abs} B`
  if (abs < 1024 * 1024) return `${sign}${(abs / 1024).toFixed(1)} KB`
  return `${sign}${(abs / (1024 * 1024)).toFixed(1)} MB`
}

function formatSimilarReason(reason: SimilarAssetReason, t: TranslatorFn): string {
  switch (reason) {
    case 'visual_phash':
      return t('similar.reasonVisual')
    case 'shared_tags':
      return t('similar.reasonTags')
    case 'same_kind_palette':
      return t('similar.reasonPalette')
    default:
      return t('similar.reasonRelated')
  }
}

export function AssetSimilarSection({
  assetId,
  currentAsset,
  readOnly = false,
  onSelectAsset,
  onSyncedTags,
}: AssetSimilarSectionProps) {
  const { t } = useI18n()
  const ct = useCraftT()
  const v = useM20VaultT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [compareId, setCompareId] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)

  const similarQuery = useQuery({
    queryKey: assetSimilarityQueryKey(assetId, 6),
    queryFn: ({ signal }) => getSimilarAssets(assetId, 6, signal),
    enabled: Boolean(assetId),
    staleTime: 30_000,
    retry: false,
  })

  const items = similarQuery.data?.items ?? []
  if (similarQuery.isError) {
    return (
      <section
        data-testid="asset-similar-error"
        className="flex items-center gap-2 border-b border-[var(--line)] py-3 text-[11px] text-[var(--danger)]"
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 flex-1">{ct('errorBody')}</span>
        <button
          type="button"
          className="font-medium underline underline-offset-2 cursor-pointer"
          onClick={() => void similarQuery.refetch()}
        >
          {ct('retry')}
        </button>
      </section>
    )
  }
  if (items.length === 0) return null

  const compareItem = compareId
    ? (items.find((item) => item.asset.id === compareId) ?? items[0])
    : null
  const currentTags = new Set((currentAsset?.tags ?? []).map(formatTagLabel))
  const compareTags = (compareItem?.asset.tags ?? []).map(formatTagLabel)
  const sharedTags = compareTags.filter((tg) => currentTags.has(tg))
  const missingTags = compareTags.filter((tg) => !currentTags.has(tg))

  const handleSyncTags = async () => {
    if (!currentAsset || readOnly || syncing || missingTags.length === 0) return
    setSyncing(true)
    try {
      const next = await patchAsset(
        currentAsset.id,
        { tags: [...new Set([...currentTags, ...missingTags])] },
        currentAsset.etag,
      )
      qc.setQueryData(queryKeys.vaultAsset(next.id), next)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      onSyncedTags?.(next)
      pushToast({ tone: 'success', title: v('similar.syncedTags', { count: missingTags.length }) })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSyncing(false)
    }
  }

  return (
    <section
      data-testid="asset-similar-section"
      className="space-y-2 border-b border-[var(--line)] py-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
          <Sparkles className="h-3 w-3 text-[var(--signal)]" />
          <span>{t('similar.title')}</span>
        </span>
        <div className="flex items-center gap-1.5">
          {currentAsset && (
            <button
              type="button"
              data-testid="similar-compare-toggle"
              aria-pressed={Boolean(compareItem)}
              onClick={() => setCompareId((curr) => (curr ? null : (items[0]?.asset.id ?? null)))}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                compareItem
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
                  : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              <ArrowLeftRight className="h-2.5 w-2.5" />
              <span>{v('similar.compareToggle')}</span>
            </button>
          )}
          <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
            {items.length}
          </span>
        </div>
      </div>

      {compareItem && currentAsset && (
        <div
          data-testid="similar-compare-card"
          className="space-y-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-rail)]/70 p-2.5 text-[10.5px]"
        >
          <div className="flex items-center justify-between gap-2 font-medium text-[var(--ink)]">
            <span>{v('similar.compareTitle')}</span>
            <span className="font-mono text-[10px] text-[var(--ink-3)]">
              {v('similar.sizeDelta')}:{' '}
              {formatSizeDelta(currentAsset.blob?.size, compareItem.asset.blob?.size)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[7px] bg-[var(--bg-surface)] p-1.5">
              <div className="truncate font-medium text-[var(--ink)]">
                {currentAsset.title || currentAsset.id}
              </div>
              <div className="font-mono text-[9.5px] text-[var(--ink-3)]">
                {currentAsset.blob?.width && currentAsset.blob?.height
                  ? `${currentAsset.blob.width}×${currentAsset.blob.height}`
                  : '—'}
              </div>
            </div>
            <div className="rounded-[7px] bg-[var(--bg-surface)] p-1.5">
              <div className="truncate font-medium text-[var(--ink)]">
                {compareItem.asset.title || compareItem.asset.id}
              </div>
              <div className="font-mono text-[9.5px] text-[var(--ink-3)]">
                {compareItem.asset.blob?.width && compareItem.asset.blob?.height
                  ? `${compareItem.asset.blob.width}×${compareItem.asset.blob.height}`
                  : '—'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {sharedTags.map((tg) => (
              <span
                key={`shared-${tg}`}
                className="rounded-full bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] text-[var(--ink-2)]"
              >
                #{tg}
              </span>
            ))}
            {missingTags.map((tg) => (
              <span
                key={`missing-${tg}`}
                className="rounded-full border border-[var(--signal)]/40 bg-[var(--signal-bg)] px-1.5 py-0.5 text-[9.5px] text-[var(--signal)]"
              >
                +#{tg}
              </span>
            ))}
          </div>

          {!readOnly && (
            <button
              type="button"
              data-testid="similar-sync-tags-btn"
              disabled={syncing || missingTags.length === 0}
              onClick={() => void handleSyncTags()}
              className="w-full cursor-pointer rounded-[7px] bg-[var(--ink)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--accent-fg)] disabled:opacity-45"
            >
              {missingTags.length > 0 ? v('similar.syncTags') : v('similar.noTagDiff')}
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        {items.slice(0, 6).map((item) => {
          const kind = resolveAssetMediaKind(item.asset)
          const pct = Math.round(Math.min(1, Math.max(0, item.similarity_score)) * 100)
          const reasonLabel = formatSimilarReason(item.reason, t)
          const thumbSrc =
            kind === 'image' || kind === 'video'
              ? item.asset.thumb_url || resolveAssetMediaUrl(item.asset.id, 'thumb256')
              : null
          const primaryHex = item.asset.blob?.palette?.[0]

          return (
            <button
              key={item.asset.id}
              type="button"
              data-testid={`similar-asset-${item.asset.id}`}
              onClick={() => onSelectAsset(item.asset.id)}
              className="group flex flex-col overflow-hidden rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] text-left transition-colors hover:border-[var(--line-strong)] cursor-pointer"
            >
              <div className="relative h-16 w-full overflow-hidden bg-[var(--bg-canvas)]">
                {thumbSrc ? (
                  <img
                    src={thumbSrc}
                    alt={item.asset.title || item.asset.id}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center gap-1.5 px-2 text-[var(--ink-3)]">
                    {primaryHex && (
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-[var(--line)]"
                        style={{ backgroundColor: primaryHex }}
                      />
                    )}
                    {kind === 'audio' ? (
                      <Music className="h-4 w-4" />
                    ) : (
                      <FileText className="h-4 w-4" />
                    )}
                  </div>
                )}

                <span
                  data-testid={`similar-score-${item.asset.id}`}
                  className="absolute right-1 top-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/95 px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums text-[var(--ink)]"
                >
                  {t('similar.matchPct', { pct })}
                </span>
              </div>

              <div className="space-y-0.5 p-1.5">
                <div className="truncate text-[10.5px] font-medium text-[var(--ink)]">
                  {item.asset.title || item.asset.id}
                </div>
                <div
                  data-testid={`similar-reason-${item.asset.id}`}
                  className="truncate text-[9.5px] text-[var(--ink-3)]"
                >
                  {reasonLabel}
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
