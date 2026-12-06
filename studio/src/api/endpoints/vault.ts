import { host } from '../../host'
import { encodePathSegment, request, requestWithMeta } from '../client'
import type {
  AssetAlphaFilter,
  AssetAspectFilter,
  AssetDTO,
  AssetKind,
  AssetRights,
  AssetSensitivity,
  AssetSlot,
  AssetViewID,
  BatchAssetsRequest,
  BatchAssetsResponse,
  CollectionDTO,
  CollectionItemDTO,
  CollectionKind,
  CreateCollectionRequest,
  CreateTemplateAssetLinkRequest,
  IngestAssetResponse,
  LinkPurpose,
  ListAssetsResponse,
  ListCollectionsResponse,
  ListTemplateAssetLinksResponse,
  MediaCapResponse,
  MediaVariant,
  QAStatus,
  SeedSamplesResponse,
  TemplateAssetLinkDTO,
  UpdateAssetRequest,
  UpdateCollectionRequest,
  UpsertCollectionItemRequest,
  VaultFacetsResponse,
} from '../types.gen'

const BASE = '/api/v1/vault'

/** Threshold above which desktop WebView requests a loopback capability URL for Range streaming. */
export const LARGE_MEDIA_THRESHOLD_BYTES = 8 * 1024 * 1024

export interface ListAssetsParams {
  q?: string
  slot?: AssetSlot | string
  tag?: string
  qa?: QAStatus | string
  kind?: AssetKind | string
  view_id?: AssetViewID | string
  color?: string
  color_dist?: number
  aspect?: AssetAspectFilter | string
  alpha?: AssetAlphaFilter | string
  collection_id?: string
  cursor?: string
}

export interface IngestAssetInput {
  file: Blob
  filename?: string
  title?: string
  note?: string
  kind?: AssetKind | string
  slot?: AssetSlot | string
  view_id?: AssetViewID | string
  rights?: AssetRights | string
  sensitivity?: AssetSensitivity | string
  source_label?: string
}

export interface ListLinksParams {
  asset_id?: string
  repo_id?: string
  solution_ref?: string
  role?: string
  locale?: string
  purpose?: LinkPurpose | string
}

function sanitizeDisplayFilename(name?: string): string {
  if (!name) return 'upload.bin'
  const base = name.split(/[\\/]/).pop()?.trim() || 'upload.bin'
  return base.slice(0, 128)
}

function sanitizeSourceLabel(label?: string): string {
  const cleaned = (label ?? 'upload').trim()
  if (!cleaned || /[\\/]/.test(cleaned)) {
    return 'upload'
  }
  return cleaned.slice(0, 64)
}

export function listAssets(
  params?: ListAssetsParams,
  signal?: AbortSignal,
): Promise<ListAssetsResponse> {
  const sp = new URLSearchParams()
  if (params?.q) sp.set('q', params.q)
  if (params?.slot) sp.set('slot', params.slot)
  if (params?.tag) sp.set('tag', params.tag)
  if (params?.qa) sp.set('qa', params.qa)
  if (params?.kind) sp.set('kind', params.kind)
  if (params?.view_id) sp.set('view_id', params.view_id)
  if (params?.color) sp.set('color', params.color)
  if (params?.color_dist !== undefined) sp.set('color_dist', String(params.color_dist))
  if (params?.aspect) sp.set('aspect', params.aspect)
  if (params?.alpha) sp.set('alpha', params.alpha)
  if (params?.collection_id) sp.set('collection_id', params.collection_id)
  if (params?.cursor) sp.set('cursor', params.cursor)
  const qs = sp.toString()
  return request<ListAssetsResponse>(`${BASE}/assets${qs ? `?${qs}` : ''}`, { signal })
}

export async function getAsset(assetId: string, signal?: AbortSignal): Promise<AssetDTO> {
  const { data, etag } = await requestWithMeta<AssetDTO>(
    `${BASE}/assets/${encodePathSegment(assetId)}`,
    { signal },
  )
  if (etag && !data.etag) {
    return { ...data, etag }
  }
  return data
}

export function ingestAsset(
  input: IngestAssetInput,
  signal?: AbortSignal,
): Promise<IngestAssetResponse> {
  const form = new FormData()
  const safeName = sanitizeDisplayFilename(
    input.filename ?? (input.file instanceof File ? input.file.name : undefined),
  )
  // Streaming multipart ingest reads parts sequentially: append metadata BEFORE `file`
  // so the server captures source_label/slot/title before streaming blob bytes.
  form.append('source_label', sanitizeSourceLabel(input.source_label))
  if (input.title) form.append('title', input.title)
  if (input.note) form.append('note', input.note)
  if (input.kind) form.append('kind', input.kind)
  if (input.slot) form.append('slot', input.slot)
  if (input.view_id) form.append('view_id', input.view_id)
  if (input.rights) form.append('rights', input.rights)
  if (input.sensitivity) form.append('sensitivity', input.sensitivity)
  form.append('file', input.file, safeName)

  return request<IngestAssetResponse>(`${BASE}/assets:ingest`, {
    method: 'POST',
    body: form,
    signal,
  })
}

export async function patchAsset(
  assetId: string,
  body: UpdateAssetRequest,
  ifMatch: string,
): Promise<AssetDTO> {
  const { data, etag } = await requestWithMeta<AssetDTO>(
    `${BASE}/assets/${encodePathSegment(assetId)}`,
    {
      method: 'PATCH',
      body,
      ifMatch,
    },
  )
  if (etag && !data.etag) {
    return { ...data, etag }
  }
  return data
}

export function deleteAsset(
  assetId: string,
  ifMatch: string,
): Promise<{ deleted?: string } | void> {
  return request<{ deleted?: string } | void>(
    `${BASE}/assets/${encodePathSegment(assetId)}`,
    {
      method: 'DELETE',
      ifMatch,
    },
  )
}

export function listCollections(
  params?: { kind?: CollectionKind | string },
  signal?: AbortSignal,
): Promise<ListCollectionsResponse> {
  const sp = new URLSearchParams()
  if (params?.kind) sp.set('kind', params.kind)
  const qs = sp.toString()
  return request<ListCollectionsResponse>(`${BASE}/collections${qs ? `?${qs}` : ''}`, { signal })
}

export async function getCollection(
  collectionId: string,
  signal?: AbortSignal,
): Promise<CollectionDTO> {
  const { data, etag } = await requestWithMeta<CollectionDTO>(
    `${BASE}/collections/${encodePathSegment(collectionId)}`,
    { signal },
  )
  if (etag && !data.etag) {
    return { ...data, etag }
  }
  return data
}

export function createCollection(body: CreateCollectionRequest): Promise<CollectionDTO> {
  return request<CollectionDTO>(`${BASE}/collections`, {
    method: 'POST',
    body,
  })
}

export async function patchCollection(
  collectionId: string,
  body: UpdateCollectionRequest,
  ifMatch: string,
): Promise<CollectionDTO> {
  const { data, etag } = await requestWithMeta<CollectionDTO>(
    `${BASE}/collections/${encodePathSegment(collectionId)}`,
    {
      method: 'PATCH',
      body,
      ifMatch,
    },
  )
  if (etag && !data.etag) {
    return { ...data, etag }
  }
  return data
}

export function deleteCollection(
  collectionId: string,
  ifMatch: string,
): Promise<{ deleted?: string } | void> {
  return request<{ deleted?: string } | void>(
    `${BASE}/collections/${encodePathSegment(collectionId)}`,
    {
      method: 'DELETE',
      ifMatch,
    },
  )
}

export function getVaultFacets(signal?: AbortSignal): Promise<VaultFacetsResponse> {
  return request<VaultFacetsResponse>(`${BASE}/facets`, { signal })
}

export function upsertCollectionItem(
  collectionId: string,
  body: UpsertCollectionItemRequest,
  ifMatch?: string,
): Promise<CollectionItemDTO | CollectionDTO> {
  return request<CollectionItemDTO | CollectionDTO>(
    `${BASE}/collections/${encodePathSegment(collectionId)}/items`,
    {
      method: 'PUT',
      body,
      ifMatch,
    },
  )
}

export function removeCollectionItem(
  collectionId: string,
  assetId: string,
): Promise<void> {
  return request<void>(
    `${BASE}/collections/${encodePathSegment(collectionId)}/items/${encodePathSegment(assetId)}`,
    {
      method: 'DELETE',
    },
  )
}

export function batchAssets(body: BatchAssetsRequest): Promise<BatchAssetsResponse> {
  return request<BatchAssetsResponse>(`${BASE}/assets:batch`, {
    method: 'POST',
    body,
  })
}

export function seedVaultSamples(): Promise<SeedSamplesResponse> {
  return request<SeedSamplesResponse>(`${BASE}/samples:seed`, {
    method: 'POST',
    body: {},
  })
}

export function listLinks(
  params?: ListLinksParams,
  signal?: AbortSignal,
): Promise<ListTemplateAssetLinksResponse> {
  const sp = new URLSearchParams()
  if (params?.asset_id) sp.set('asset_id', params.asset_id)
  if (params?.repo_id) sp.set('repo_id', params.repo_id)
  if (params?.solution_ref) sp.set('solution_ref', params.solution_ref)
  if (params?.role) sp.set('role', params.role)
  if (params?.locale) sp.set('locale', params.locale)
  if (params?.purpose) sp.set('purpose', params.purpose)
  const qs = sp.toString()
  return request<ListTemplateAssetLinksResponse>(`${BASE}/links${qs ? `?${qs}` : ''}`, { signal })
}

export function createLink(body: CreateTemplateAssetLinkRequest): Promise<TemplateAssetLinkDTO> {
  return request<TemplateAssetLinkDTO>(`${BASE}/links`, {
    method: 'POST',
    body,
  })
}

export function deleteLink(linkId: string): Promise<void> {
  return request<void>(`${BASE}/links/${encodePathSegment(linkId)}`, {
    method: 'DELETE',
  })
}

export function requestMediaCap(
  assetId: string,
  variant: MediaVariant = 'original',
  signal?: AbortSignal,
): Promise<MediaCapResponse> {
  return request<MediaCapResponse>(`${BASE}/media-cap`, {
    method: 'POST',
    body: { asset_id: assetId, variant },
    signal,
  })
}

/**
 * Dual-channel zero-path-leak media URL resolver:
 * - On MyGo desktop host for derived thumb256/preview1024: same-origin `/media/{assetId}/{variant}`
 *   served over `mygo://localhost` with immutable ETag caching and zero Canvas CORS pollution.
 * - On Browser host or `original` variant: `/api/v1/vault/assets/{assetId}/content?variant=...`.
 */
export function resolveAssetMediaUrl(
  assetId: string,
  variant: MediaVariant = 'thumb256',
  hostKind: 'browser' | 'mygo' = host.kind,
): string {
  const encodedId = encodePathSegment(assetId)
  if (hostKind === 'mygo' && (variant === 'thumb256' || variant === 'preview1024')) {
    return `/media/${encodedId}/${variant}`
  }
  return `${BASE}/assets/${encodedId}/content?variant=${encodeURIComponent(variant)}`
}

export function needsCapabilityMediaStream(
  asset: Pick<AssetDTO, 'blob'>,
  variant: MediaVariant = 'original',
): boolean {
  if (variant === 'thumb256') return false
  const mime = asset.blob?.mime ?? ''
  const size = asset.blob?.size ?? 0
  if (mime.startsWith('video/') || mime.startsWith('audio/')) {
    return true
  }
  return variant === 'original' && size > LARGE_MEDIA_THRESHOLD_BYTES
}

/**
 * Resolves a media URL suitable for large (>8 MiB) originals or Range-seekable video/audio.
 * Uses POST /api/v1/vault/media-cap when streaming over loopback capability server is needed,
 * falling back cleanly to resolveAssetMediaUrl if the capability endpoint is unavailable.
 */
export async function resolveLargeMediaUrl(
  asset: Pick<AssetDTO, 'id' | 'blob'>,
  variant: MediaVariant = 'original',
  hostKind: 'browser' | 'mygo' = host.kind,
  signal?: AbortSignal,
): Promise<string> {
  if (needsCapabilityMediaStream(asset, variant)) {
    try {
      const cap = await requestMediaCap(asset.id, variant, signal)
      if (cap?.url) {
        return cap.url
      }
    } catch {
      // Fallback to standard HTTP content endpoint.
    }
  }
  return resolveAssetMediaUrl(asset.id, variant, hostKind)
}

export function formatWeftAssetRef(assetId: string): string {
  return `weft://asset/${assetId}`
}
