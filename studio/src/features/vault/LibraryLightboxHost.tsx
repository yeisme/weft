import { lazy, Suspense } from 'react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { isSandboxedHtmlOrSvg, resolveAssetMediaKind } from './media/mediaKind'
import { toggleQueryPredicate } from './querySyntax'

const AssetLightbox = lazy(() =>
  import('./AssetLightbox').then((m) => ({ default: m.AssetLightbox })),
)

interface LibraryLightboxHostProps {
  asset?: AssetDTO
  siblings: AssetDTO[]
  /** Length of the whole list, loaded or not. */
  total?: number
  /** Current multi-selection. With exactly two images checked, Quick Look opens in compare mode (#16). */
  selectedAssets: AssetDTO[]
  readOnly: boolean
  /** Off when the page describes the asset itself, as the trash does. */
  details?: boolean
  /** Current library query; colour and tag filters from the inspector are merged into it. */
  query: string
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onSelectAssetId: (assetId: string) => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onQuickRate: (asset: AssetDTO, rating: number) => Promise<void> | void
  onUpdated: (asset: AssetDTO) => void
  onDeleted: (assetId: string) => void
  /** Leave Quick Look and run a new query (used by "find similar colour" and tag chips). */
  onExitToQuery: (query: string) => void
}

/** Quick Look wiring for the Library route: navigation, rating, QA and filter-by-colour exits. */
export function LibraryLightboxHost({
  asset,
  siblings,
  total,
  selectedAssets,
  readOnly,
  details,
  query,
  onClose,
  onPrev,
  onNext,
  onSelectAssetId,
  onQuickQA,
  onQuickRate,
  onUpdated,
  onDeleted,
  onExitToQuery,
}: LibraryLightboxHostProps) {
  if (!asset) return null
  const index = siblings.findIndex((item) => item.id === asset.id)
  const isPlainImage = (item: AssetDTO) =>
    resolveAssetMediaKind(item) === 'image' && !isSandboxedHtmlOrSvg(item.blob?.mime, 'image')
  const compareWith = selectedAssets.length === 2 && isPlainImage(asset)
    ? selectedAssets.find((item) => item.id !== asset.id && isPlainImage(item))
    : undefined
  const compareUrl = compareWith
    ? compareWith.preview_url || resolveAssetMediaUrl(compareWith.id, 'preview1024')
    : undefined
  return (
    <Suspense fallback={null}>
      <AssetLightbox
        asset={asset}
        siblings={siblings}
        total={total}
        compareUrl={compareUrl}
        hasPrev={index > 0}
        hasNext={index >= 0 && index < siblings.length - 1}
        readOnly={readOnly}
        details={details}
        onClose={onClose}
        onPrev={onPrev}
        onNext={onNext}
        onQuickQA={onQuickQA}
        onQuickRate={onQuickRate}
        onUpdated={onUpdated}
        onDeleted={onDeleted}
        onFindSimilarColor={(hex) => onExitToQuery(toggleQueryPredicate(query, 'color', hex))}
        onFilterByTag={(tag) => onExitToQuery(toggleQueryPredicate(query, 'tag', tag))}
        onSelectAssetId={onSelectAssetId}
      />
    </Suspense>
  )
}
