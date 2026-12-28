import { host } from '../../host'
import { PREVIEW_VERSION } from '../../formats/registry'
import { useI18nStore, type StudioLocale } from '../../i18n'
import { encodePathSegment, request, requestWithMeta } from '../client'
import type {
  AssetDTO,
  AssetRights,
  AssetSensitivity,
  AssetSortMode,
  AssetStage,
  AutoTagRequest,
  AutoTagResponse,
  BatchAssetsRequest,
  BatchAssetsResponse,
  CollectionDTO,
  CollectionKind,
  CreateCollectionRequest,
  IngestAssetResponse,
  ListAssetsResponse,
  ListCollectionsResponse,
  MediaCapResponse,
  MediaKind,
  MediaVariant,
  QAStatus,
  SourceType,
  StarterSeedResponse,
  SummarizeRequest,
  SummarizeResponse,
  UpdateAssetRequest,
  UpdateCollectionRequest,
  VaultFacetsResponse,
} from '../types.gen'

const BASE = '/api/v1/vault'

export const LARGE_MEDIA_THRESHOLD_BYTES = 8 * 1024 * 1024

export interface ListAssetsParams {
  q?: string
  stage?: AssetStage | string
  type?: MediaKind | string
  source?: SourceType | string
  tag?: string
  collection_id?: string
  /** With a folder: everything below it as well. */
  deep?: boolean
  project_id?: string
  color?: string
  aspect?: string
  qa?: QAStatus | string
  rating_min?: number
  sort?: AssetSortMode
  /** The same order from the other end. */
  reverse?: boolean
  cursor?: string
  limit?: number
}

export interface IngestAssetInput {
  file: Blob
  filename?: string
  title?: string
  note?: string
  summary?: string
  stage?: AssetStage
  rating?: number
  source_type?: SourceType
  source_url?: string
  source_label?: string
  language?: string
  tags?: string[]
  collection_id?: string
  rights?: AssetRights
  sensitivity?: AssetSensitivity
}

function sanitizeDisplayFilename(name?: string): string {
  if (!name) return 'upload.bin'
  const base = name.split(/[\\/]/).pop()?.trim() || 'upload.bin'
  return base
}

function sanitizeSourceLabel(label?: string): string {
  const cleaned = (label ?? 'upload').trim()
  if (!cleaned || /[\\/]/.test(cleaned)) return 'upload'
  return cleaned.slice(0, 64)
}

export function listAssets(
  params?: ListAssetsParams,
  signal?: AbortSignal,
): Promise<ListAssetsResponse> {
  const sp = new URLSearchParams()
  if (params?.q) sp.set('q', params.q)
  if (params?.stage) sp.set('stage', params.stage)
  if (params?.type) sp.set('type', params.type)
  if (params?.source) sp.set('source', params.source)
  if (params?.tag) sp.set('tag', params.tag)
  if (params?.collection_id) sp.set('collection_id', params.collection_id)
  if (params?.deep) sp.set('deep', '1')
  if (params?.project_id) sp.set('project_id', params.project_id)
  if (params?.color) sp.set('color', params.color)
  if (params?.aspect) sp.set('aspect', params.aspect)
  if (params?.qa) sp.set('qa', params.qa)
  if (params?.rating_min !== undefined && params.rating_min > 0) {
    sp.set('rating_min', String(params.rating_min))
  }
  if (params?.sort) sp.set('sort', params.sort)
  if (params?.reverse) sp.set('reverse', '1')
  if (params?.cursor) sp.set('cursor', params.cursor)
  if (params?.limit !== undefined) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return request<ListAssetsResponse>(`${BASE}/assets${qs ? `?${qs}` : ''}`, { signal })
}

export async function getAsset(assetId: string, signal?: AbortSignal): Promise<AssetDTO> {
  const { data, etag } = await requestWithMeta<AssetDTO>(
    `${BASE}/assets/${encodePathSegment(assetId)}`,
    { signal },
  )
  return etag && !data.etag ? { ...data, etag } : data
}

export function ingestAsset(
  input: IngestAssetInput,
  signal?: AbortSignal,
): Promise<IngestAssetResponse> {
  const form = new FormData()
  const safeName = sanitizeDisplayFilename(
    input.filename ?? (input.file instanceof File ? input.file.name : undefined),
  )
  // Streaming multipart ingest reads metadata fields before the `file` blob part.
  form.append('source_label', sanitizeSourceLabel(input.source_label))
  if (input.title) form.append('title', input.title)
  if (input.note) form.append('note', input.note)
  if (input.summary) form.append('summary', input.summary)
  if (input.stage) form.append('stage', input.stage)
  if (input.rating !== undefined) form.append('rating', String(input.rating))
  if (input.source_type) form.append('source_type', input.source_type)
  if (input.source_url) form.append('source_url', input.source_url)
  if (input.language) form.append('language', input.language)
  if (input.tags && input.tags.length > 0) form.append('tags', input.tags.join(','))
  if (input.collection_id) form.append('collection_id', input.collection_id)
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
  ifMatch?: string,
): Promise<AssetDTO> {
  const { data, etag } = await requestWithMeta<AssetDTO>(
    `${BASE}/assets/${encodePathSegment(assetId)}`,
    { method: 'PATCH', body, ifMatch },
  )
  return etag && !data.etag ? { ...data, etag } : data
}

export function deleteAsset(
  assetId: string,
  ifMatch?: string,
): Promise<{ deleted: string }> {
  const suffix = ifMatch ? '' : '?force=true'
  return request<{ deleted: string }>(
    `${BASE}/assets/${encodePathSegment(assetId)}${suffix}`,
    { method: 'DELETE', ifMatch },
  )
}

export function batchAssets(body: BatchAssetsRequest): Promise<BatchAssetsResponse> {
  return request<BatchAssetsResponse>(`${BASE}/assets:batch`, {
    method: 'POST',
    body,
  })
}

export function autoTagAsset(
  assetId: string,
  body: AutoTagRequest = {},
): Promise<AutoTagResponse> {
  return request<AutoTagResponse>(`${BASE}/assets/${encodePathSegment(assetId)}:auto-tag`, {
    method: 'POST',
    body,
  })
}

export interface RefreshUrlResponse {
  asset: AssetDTO
  fetched: boolean
  fetch_note?: string
}

export function refreshAssetUrl(assetId: string): Promise<RefreshUrlResponse> {
  return request<RefreshUrlResponse>(`${BASE}/assets/${encodePathSegment(assetId)}:refresh-url`, {
    method: 'POST',
    body: {},
  })
}

export function summarizeAsset(
  assetId: string,
  body: SummarizeRequest = {},
): Promise<SummarizeResponse> {
  return request<SummarizeResponse>(`${BASE}/assets/${encodePathSegment(assetId)}:summarize`, {
    method: 'POST',
    body,
  })
}

export function getVaultFacets(signal?: AbortSignal): Promise<VaultFacetsResponse & { by_family?: Record<string, number> }> {
  return request<VaultFacetsResponse>(`${BASE}/facets`, { signal })
}

export function seedStarterWorkspace(locale?: StudioLocale): Promise<StarterSeedResponse> {
  const effective = locale ?? useI18nStore.getState().locale
  const qs = effective === 'en' && !locale ? '' : `?locale=${encodeURIComponent(effective)}`
  return request<StarterSeedResponse>(`${BASE}/starter:seed${qs}`, {
    method: 'POST',
    body: { locale: effective },
    headers: { 'Accept-Language': effective },
  })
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

export function getCollection(collectionId: string, signal?: AbortSignal): Promise<CollectionDTO> {
  return request<CollectionDTO>(`${BASE}/collections/${encodePathSegment(collectionId)}`, { signal })
}

export function createCollection(body: CreateCollectionRequest): Promise<CollectionDTO> {
  return request<CollectionDTO>(`${BASE}/collections`, { method: 'POST', body })
}

export function patchCollection(
  collectionId: string,
  body: UpdateCollectionRequest,
): Promise<CollectionDTO> {
  return request<CollectionDTO>(`${BASE}/collections/${encodePathSegment(collectionId)}`, {
    method: 'PATCH',
    body,
  })
}

/** `change_id` names the undo snapshot; daemons that predate reversible folder deletion omit it. */
export function deleteCollection(collectionId: string): Promise<{ deleted: string; change_id?: string }> {
  return request<{ deleted: string; change_id?: string }>(`${BASE}/collections/${encodePathSegment(collectionId)}`, {
    method: 'DELETE',
  })
}

export function addCollectionItem(
  collectionId: string,
  assetId: string,
  position?: number,
): Promise<CollectionDTO> {
  return request<CollectionDTO>(`${BASE}/collections/${encodePathSegment(collectionId)}/items`, {
    method: 'POST',
    body: position !== undefined ? { asset_id: assetId, position } : { asset_id: assetId },
  })
}

export function removeCollectionItem(
  collectionId: string,
  assetId: string,
): Promise<{ removed: string }> {
  return request<{ removed: string }>(
    `${BASE}/collections/${encodePathSegment(collectionId)}/items/${encodePathSegment(assetId)}`,
    { method: 'DELETE' },
  )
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

export function resolveAssetMediaUrl(
  assetId: string,
  variant: MediaVariant | 'display' | 'turntable' | 'strip' | 'sheet' | 'text' = 'thumb256',
  hostKind: 'browser' | 'mygo' = host.kind,
): string {
  const encodedId = encodePathSegment(assetId)
  if (hostKind === 'mygo' && (variant === 'thumb256' || variant === 'preview1024')) {
    return `/media/${encodedId}/${variant}?v=${PREVIEW_VERSION}`
  }
  const edition = variant === 'original' ? '' : `&v=${PREVIEW_VERSION}`
  return `${BASE}/assets/${encodedId}/content?variant=${encodeURIComponent(variant)}${edition}`
}

export function formatWeftAssetRef(assetId: string): string {
  return `weft://asset/${assetId}`
}

export function formatTagLabel(tag: { ns: string; value: string }): string {
  return !tag.ns || tag.ns === 'tag' ? tag.value : `${tag.ns}:${tag.value}`
}

export function openAsset(id: string) {
  return request<{ ok: boolean }>(BASE + '/assets/' + encodePathSegment(id) + ':open', { method: 'POST' })
}

export function pendingPreviews(signal: AbortSignal) {
  return request<{ items: AssetDTO[] }>(BASE + '/previews:pending?limit=20&for=video,woff2', { signal })
}

export function submitPreview(id: string, image: Blob, facts: Record<string, number>, signal: AbortSignal) {
  const body = new FormData()
  body.append('image', image, 'preview.png')
  body.append('facts', JSON.stringify(facts))
  return request<{ ok: boolean }>(BASE + '/assets/' + encodePathSegment(id) + '/preview', {
    method: 'PUT', body, signal,
  })
}
