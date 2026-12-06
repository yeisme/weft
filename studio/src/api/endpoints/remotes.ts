import { encodePathSegment, request } from '../client'
import type {
  CreateRemoteSourceRequest,
  ForkSolutionRequest,
  ForkSolutionResponse,
  InstallRemoteItemRequest,
  InstallRemoteItemResponse,
  ListRemoteSourcesResponse,
  RemoteCatalogResponse,
  RemoteSourceDTO,
  SyncRemoteSourceResponse,
} from '../types.gen'

const BASE = '/api/v1'

export function listRemoteSources(signal?: AbortSignal): Promise<ListRemoteSourcesResponse> {
  return request<ListRemoteSourcesResponse>(`${BASE}/remotes`, { signal })
}

export function createRemoteSource(body: CreateRemoteSourceRequest): Promise<RemoteSourceDTO> {
  return request<RemoteSourceDTO>(`${BASE}/remotes`, {
    method: 'POST',
    body,
  })
}

export function deleteRemoteSource(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/remotes/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function getRemoteCatalog(
  id: string,
  signal?: AbortSignal,
): Promise<RemoteCatalogResponse> {
  return request<RemoteCatalogResponse>(`${BASE}/remotes/${encodePathSegment(id)}/catalog`, {
    signal,
  })
}

export function syncRemoteSource(id: string): Promise<SyncRemoteSourceResponse> {
  return request<SyncRemoteSourceResponse>(`${BASE}/remotes/${encodePathSegment(id)}:sync`, {
    method: 'POST',
    body: {},
  })
}

export function installRemoteItem(
  id: string,
  body: InstallRemoteItemRequest,
): Promise<InstallRemoteItemResponse> {
  return request<InstallRemoteItemResponse>(`${BASE}/remotes/${encodePathSegment(id)}:install`, {
    method: 'POST',
    body,
  })
}

export function forkSolution(
  repoId: string,
  pkg: string,
  id: string,
  body: ForkSolutionRequest,
): Promise<ForkSolutionResponse> {
  return request<ForkSolutionResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions/${encodePathSegment(pkg)}/${encodePathSegment(id)}:fork`,
    {
      method: 'POST',
      body,
    },
  )
}
