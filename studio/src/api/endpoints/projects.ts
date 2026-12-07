import { encodePathSegment, getSessionToken, request } from '../client'
import type {
  CreateProjectRequest,
  CreatorProjectDTO,
  ImportPackResponse,
  ListProjectsResponse,
  PackAuditResponse,
  ProjectAssetRole,
  ProjectStage,
  UpdateProjectRequest,
} from '../types.gen'

const BASE = '/api/v1/projects'

export function listProjects(
  stage?: ProjectStage | string,
  signal?: AbortSignal,
): Promise<ListProjectsResponse> {
  const qs = stage ? `?stage=${encodeURIComponent(stage)}` : ''
  return request<ListProjectsResponse>(`${BASE}${qs}`, { signal })
}

export function getProject(id: string, signal?: AbortSignal): Promise<CreatorProjectDTO> {
  return request<CreatorProjectDTO>(`${BASE}/${encodePathSegment(id)}`, { signal })
}

export function createProject(body: CreateProjectRequest): Promise<CreatorProjectDTO> {
  return request<CreatorProjectDTO>(BASE, { method: 'POST', body })
}

export function updateProject(id: string, body: UpdateProjectRequest): Promise<CreatorProjectDTO> {
  return request<CreatorProjectDTO>(`${BASE}/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteProject(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/${encodePathSegment(id)}`, { method: 'DELETE' })
}

export function addProjectAsset(
  projectId: string,
  body: { asset_id: string; role?: ProjectAssetRole; position?: number },
): Promise<CreatorProjectDTO> {
  return request<CreatorProjectDTO>(`${BASE}/${encodePathSegment(projectId)}/assets`, {
    method: 'POST',
    body,
  })
}

export function removeProjectAsset(
  projectId: string,
  assetId: string,
): Promise<{ removed: string }> {
  return request<{ removed: string }>(
    `${BASE}/${encodePathSegment(projectId)}/assets/${encodePathSegment(assetId)}`,
    { method: 'DELETE' },
  )
}

export function promoteProject(
  projectId: string,
  body: { stage: 'building' | 'realized' | 'monetized'; cascade_assets?: boolean },
): Promise<CreatorProjectDTO> {
  return request<CreatorProjectDTO>(`${BASE}/${encodePathSegment(projectId)}:promote`, {
    method: 'POST',
    body,
  })
}

export async function exportProjectPack(
  projectId: string,
  slug: string,
  includePrivate = false,
): Promise<void> {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  const token = getSessionToken()
  if (token) headers.set('X-Weft-Token', token)
  const res = await fetch(`${BASE}/${encodePathSegment(projectId)}:export-pack`, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({ include_private: includePrivate }),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(errText || `Export failed (HTTP ${res.status})`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${slug || projectId}.weftpack`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function importPack(file: File, dryRun = false): Promise<ImportPackResponse> {
  const form = new FormData()
  form.append('file', file, file.name || 'pack.weftpack')
  const qs = dryRun ? '?dry_run=true' : ''
  return request<ImportPackResponse>(`/api/v1/packs:import${qs}`, {
    method: 'POST',
    body: form,
  })
}

export function getProjectPackAudit(
  projectId: string,
  signal?: AbortSignal,
): Promise<PackAuditResponse> {
  return request<PackAuditResponse>(`${BASE}/${encodePathSegment(projectId)}/pack-audit`, {
    signal,
  })
}

export function getProjectShowcaseUrl(projectId: string, download = false): string {
  return `${BASE}/${encodePathSegment(projectId)}/showcase.html${download ? '?download=1' : ''}`
}

export async function fetchProjectShowcaseHtml(
  projectId: string,
  signal?: AbortSignal,
): Promise<string> {
  const headers = new Headers({ Accept: 'text/html, */*' })
  const token = getSessionToken()
  if (token) headers.set('X-Weft-Token', token)
  const res = await fetch(getProjectShowcaseUrl(projectId), {
    credentials: 'same-origin',
    headers,
    signal,
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(errText || `Storefront preview failed (HTTP ${res.status})`)
  }
  return res.text()
}

export async function downloadProjectShowcaseHtml(
  projectId: string,
  slug: string,
): Promise<void> {
  const headers = new Headers({ Accept: 'text/html, */*' })
  const token = getSessionToken()
  if (token) headers.set('X-Weft-Token', token)
  const res = await fetch(getProjectShowcaseUrl(projectId, true), {
    credentials: 'same-origin',
    headers,
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(errText || `Storefront download failed (HTTP ${res.status})`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${slug || projectId}-storefront.html`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
