import { encodePathSegment, request } from '../client'
import type { AssetDTO } from '../types.gen'

const BASE = '/api/v1/vault'

export type SimilarAssetReason = 'visual_phash' | 'shared_tags' | 'same_kind_palette' | string

export interface SimilarAssetItemDTO {
  asset: AssetDTO
  similarity_score: number
  reason: SimilarAssetReason
}

export interface SimilarAssetsResponse {
  asset_id: string
  items: SimilarAssetItemDTO[]
}

export const assetSimilarityQueryKey = (assetId: string, limit = 6) =>
  ['vaultAssetSimilar', assetId, limit] as const

export async function getSimilarAssets(
  assetId: string,
  limit = 6,
  signal?: AbortSignal,
): Promise<SimilarAssetsResponse> {
  const sp = new URLSearchParams()
  if (limit > 0) sp.set('limit', String(limit))
  const qs = sp.toString()
  const raw = await request<Partial<SimilarAssetsResponse>>(
    `${BASE}/assets/${encodePathSegment(assetId)}/similar${qs ? `?${qs}` : ''}`,
    { signal },
  )
  const items = Array.isArray(raw.items)
    ? raw.items.filter(
        (entry): entry is SimilarAssetItemDTO =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          Boolean(entry.asset) &&
          typeof entry.asset.id === 'string' &&
          typeof entry.similarity_score === 'number',
      )
    : []
  return {
    asset_id: raw.asset_id ?? assetId,
    items,
  }
}
