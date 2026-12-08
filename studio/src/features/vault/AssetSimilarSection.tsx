import { useQuery } from '@tanstack/react-query'
import { FileText, Music, Sparkles } from 'lucide-react'
import {
  assetSimilarityQueryKey,
  getSimilarAssets,
  type SimilarAssetReason,
} from '../../api/endpoints/assets'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useI18n, type TranslatorFn } from '../../i18n'
import { resolveAssetMediaKind } from './media/mediaKind'

export interface AssetSimilarSectionProps {
  assetId: string
  onSelectAsset: (assetId: string) => void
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

export function AssetSimilarSection({ assetId, onSelectAsset }: AssetSimilarSectionProps) {
  const { t } = useI18n()

  const similarQuery = useQuery({
    queryKey: assetSimilarityQueryKey(assetId, 6),
    queryFn: ({ signal }) => getSimilarAssets(assetId, 6, signal),
    enabled: Boolean(assetId),
    staleTime: 30_000,
    retry: false,
  })

  const items = similarQuery.data?.items ?? []
  if (items.length === 0) return null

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
        <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
          {items.length}
        </span>
      </div>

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
