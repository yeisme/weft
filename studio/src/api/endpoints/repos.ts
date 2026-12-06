import { encodePathSegment, request } from '../client'
import type {
  HealthResponse,
  ListDependenciesResponse,
  ListReposResponse,
  RegisterRepoRequest,
  RepoCommitRequest,
  RepoCommitResponse,
  RepoDiffResponse,
  RepoDTO,
  RepoFacetsDTO,
  RepoHistoryResponse,
  RepoStatusDTO,
} from '../types.gen'

export { createAuthSession, getAuthStatus } from './auth'

const BASE = '/api/v1'

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>(`${BASE}/health`, { signal })
}

export function listDependencies(signal?: AbortSignal): Promise<ListDependenciesResponse> {
  return request<ListDependenciesResponse>(`${BASE}/dependencies`, { signal })
}

export function listRepos(signal?: AbortSignal): Promise<ListReposResponse> {
  return request<ListReposResponse>(`${BASE}/repos`, { signal })
}

export function registerRepo(body: RegisterRepoRequest): Promise<RepoDTO> {
  return request<RepoDTO>(`${BASE}/repos`, {
    method: 'POST',
    body,
  })
}

export function deleteRepo(repoId: string): Promise<{ deleted?: string } | void> {
  return request<{ deleted?: string } | void>(`${BASE}/repos/${encodePathSegment(repoId)}`, {
    method: 'DELETE',
  })
}

export function getRepoStatus(repoId: string, signal?: AbortSignal): Promise<RepoStatusDTO> {
  return request<RepoStatusDTO>(`${BASE}/repos/${encodePathSegment(repoId)}/status`, { signal })
}

export function getRepoFacets(repoId: string, signal?: AbortSignal): Promise<RepoFacetsDTO> {
  return request<RepoFacetsDTO>(`${BASE}/repos/${encodePathSegment(repoId)}/facets`, { signal })
}

export function getRepoDiff(
  repoId: string,
  params?: { path?: string },
  signal?: AbortSignal,
): Promise<RepoDiffResponse> {
  const sp = new URLSearchParams()
  if (params?.path) sp.set('path', params.path)
  const qs = sp.toString()
  return request<RepoDiffResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/diff${qs ? `?${qs}` : ''}`,
    { signal },
  )
}

export function getRepoHistory(
  repoId: string,
  params?: { path?: string; limit?: number },
  signal?: AbortSignal,
): Promise<RepoHistoryResponse> {
  const sp = new URLSearchParams()
  if (params?.path) sp.set('path', params.path)
  if (params?.limit !== undefined) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return request<RepoHistoryResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/history${qs ? `?${qs}` : ''}`,
    { signal },
  )
}

export function commitRepo(repoId: string, body: RepoCommitRequest): Promise<RepoCommitResponse> {
  return request<RepoCommitResponse>(`${BASE}/repos/${encodePathSegment(repoId)}/commit`, {
    method: 'POST',
    body,
  })
}
