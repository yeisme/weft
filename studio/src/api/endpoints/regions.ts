import { encodePathSegment, request } from '../client'
import type {
  AssetRegionDTO,
  CreateAssetRegionRequest,
  ListAssetRegionsResponse,
  UpdateAssetRegionRequest,
} from '../types.gen'

export const regionQueryKeys = {
  all: ['vaultRegions'] as const,
  byAsset: (assetId: string) => ['vaultRegions', assetId] as const,
}

function normalizeRegionsList(raw: ListAssetRegionsResponse | AssetRegionDTO[] | undefined): AssetRegionDTO[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw
  return Array.isArray(raw.items) ? raw.items : []
}

function normalizeSingleRegion(raw: AssetRegionDTO | { region: AssetRegionDTO }): AssetRegionDTO {
  if (raw && typeof raw === 'object' && 'region' in raw && raw.region) {
    return raw.region
  }
  return raw as AssetRegionDTO
}

export async function listAssetRegions(assetId: string, signal?: AbortSignal): Promise<AssetRegionDTO[]> {
  const res = await request<ListAssetRegionsResponse | AssetRegionDTO[]>(
    `/api/v1/vault/assets/${encodePathSegment(assetId)}/regions`,
    { signal },
  )
  return normalizeRegionsList(res)
}

export async function createAssetRegion(
  assetId: string,
  body: CreateAssetRegionRequest,
): Promise<AssetRegionDTO> {
  const res = await request<AssetRegionDTO | { region: AssetRegionDTO }>(
    `/api/v1/vault/assets/${encodePathSegment(assetId)}/regions`,
    { method: 'POST', body },
  )
  return normalizeSingleRegion(res)
}

export async function updateAssetRegion(
  assetId: string,
  regionId: string,
  body: UpdateAssetRegionRequest,
): Promise<AssetRegionDTO> {
  const res = await request<AssetRegionDTO | { region: AssetRegionDTO }>(
    `/api/v1/vault/assets/${encodePathSegment(assetId)}/regions/${encodePathSegment(regionId)}`,
    { method: 'PATCH', body },
  )
  return normalizeSingleRegion(res)
}

export async function deleteAssetRegion(
  assetId: string,
  regionId: string,
): Promise<{ deleted?: boolean; id?: string; change_id?: string }> {
  return request<{ deleted?: boolean; id?: string; change_id?: string }>(
    `/api/v1/vault/assets/${encodePathSegment(assetId)}/regions/${encodePathSegment(regionId)}`,
    { method: 'DELETE' },
  )
}

export function formatRegionRef(assetId: string, regionId: string): string {
  return `weft://asset/${assetId}#region=${regionId}`
}

export function formatRegionMention(assetId: string, regionId: string, label: string): string {
  const safeLabel = (label || regionId).replace(/[\r\n[\]]+/g, ' ').trim() || regionId
  return `@[${safeLabel}](${formatRegionRef(assetId, regionId)})`
}
