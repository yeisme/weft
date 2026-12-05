import { encodePathSegment, request } from '../client'
import type {
  HealthResponse,
  ListDependenciesResponse,
  ListReposResponse,
  RegisterRepoRequest,
  RepoDTO,
  RepoFacetsDTO,
  RepoStatusDTO,
} from '../types.gen'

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
