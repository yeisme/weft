import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Columns2 } from 'lucide-react'
import { assetSimilarityQueryKey, getSimilarAssets, type SimilarAssetReason } from '../../api/endpoints/assets'
import { formatTagLabel, patchAsset } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { useI18n, type TranslatorFn } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { fileSize } from './FileCard'
import { coverCrop, pictureUrl } from './media/mediaKind'
import { kindName } from './objects/objectFacts'
import { isOwnTag } from './place/tagWords'
import './place/place.css'

export interface AssetSimilarSectionProps {
  assetId: string
  currentAsset?: AssetDTO
  readOnly?: boolean
  onSelectAsset: (assetId: string) => void
  onSyncedTags?: (next: AssetDTO) => void
}

const REASONS: Partial<Record<SimilarAssetReason, Parameters<TranslatorFn>[0]>> = {
  visual_phash: 'similar.reasonVisual', shared_tags: 'similar.reasonTags', same_kind_palette: 'similar.reasonPalette',
}

/** Its picture, or its colour with its name when it has none. */
function Cover({ asset }: { asset: AssetDTO }) {
  const src = pictureUrl(asset)
  if (src) return <img src={src} alt="" loading="lazy" className={coverCrop(asset)} />
  return <i style={{ borderColor: asset.blob?.palette?.[0] }}>{asset.title}</i>
}

function Side({ asset }: { asset: AssetDTO }) {
  const zh = useI18n().locale === 'zh-CN'
  const b = asset.blob
  return (
    <figure>
      <span className="weft-similar-cover"><Cover asset={asset} /></span>
      <figcaption><b>{asset.title}</b>{[kindName(asset, zh), b?.width && b.height ? `${b.width} × ${b.height}` : '', b?.size ? fileSize(b.size) : ''].filter(Boolean).map((line) => <span key={line}>{line}</span>)}</figcaption>
    </figure>
  )
}

/** What in the library looks like it or is tagged like it. Two can be held side by side, and tags taken over. */
export function AssetSimilarSection({ assetId, currentAsset, readOnly = false, onSelectAsset, onSyncedTags }: AssetSimilarSectionProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const v = useM20VaultT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [compareId, setCompareId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const query = useQuery({
    queryKey: assetSimilarityQueryKey(assetId, 6),
    queryFn: ({ signal }) => getSimilarAssets(assetId, 6, signal),
    enabled: Boolean(assetId),
    staleTime: 30_000,
    retry: false,
  })
  const items = query.data?.items ?? []
  if (query.isError) {
    return (
      <p data-testid="asset-similar-error" className="weft-panel-similar weft-panel-none">
        {zh ? '没能找出相似的素材。' : 'Could not look for similar items.'} <button type="button" onClick={() => void query.refetch()}>{t('common.refresh')}</button>
      </p>
    )
  }
  if (!items.length) return null

  const other = compareId ? (items.find((item) => item.asset.id === compareId) ?? items[0]).asset : null
  const own = new Set((currentAsset?.tags ?? []).map(formatTagLabel))
  const theirs = (other?.tags ?? []).map(formatTagLabel).filter(isOwnTag)
  const missing = theirs.filter((tag) => !own.has(tag))
  const takeTags = async () => {
    if (!currentAsset || busy || !missing.length) return
    setBusy(true)
    try {
      const next = await patchAsset(currentAsset.id, { tags: [...own, ...missing] }, currentAsset.etag)
      onSyncedTags?.(next)
      pushToast({ tone: 'success', title: v('similar.syncedTags', { count: missing.length }) })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section data-testid="asset-similar-section" className="weft-panel-similar">
      <h3>
        {t('similar.title')}
        {currentAsset && <button type="button" className="weft-icon-btn" data-size="sm" data-testid="similar-compare-toggle" aria-pressed={Boolean(other)} aria-label={v('similar.compareToggle')} title={v('similar.compareToggle')} onClick={() => setCompareId((now) => (now ? null : items[0].asset.id))}><Columns2 size={14} strokeWidth={1.9} /></button>}
      </h3>
      {other && currentAsset && (
        <div data-testid="similar-compare-card" className="weft-panel-card weft-similar-pair">
          <div><Side asset={currentAsset} /><Side asset={other} /></div>
          {!readOnly && <button type="button" className="weft-tool" data-testid="similar-sync-tags-btn" disabled={busy || !missing.length} onClick={() => void takeTags()}>{missing.length ? (zh ? `拿来标签 ${missing.join('、')}` : `Take its tags: ${missing.join(', ')}`) : v('similar.noTagDiff')}</button>}
        </div>
      )}
      <div className="weft-similar">
        {items.slice(0, 6).map(({ asset, similarity_score: score, reason }) => {
          const why = t(REASONS[reason] ?? 'similar.reasonRelated')
          const pct = t('similar.matchPct', { pct: Math.round(Math.min(1, Math.max(0, score)) * 100) })
          return (
            <button key={asset.id} type="button" data-testid={`similar-asset-${asset.id}`} data-on={other?.id === asset.id || undefined} title={`${asset.title} · ${why} ${pct}`} aria-label={`${asset.title} · ${why} ${pct}`}
              onClick={() => (other ? setCompareId(asset.id) : onSelectAsset(asset.id))}>
              <Cover asset={asset} />
              <span><span data-testid={`similar-reason-${asset.id}`}>{why}</span> <b data-testid={`similar-score-${asset.id}`}>{pct}</b></span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
