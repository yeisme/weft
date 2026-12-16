import { getSessionToken, request } from '../client'
import type { CreatorProjectDTO } from '../types.gen'

export type ShareExportVisibility = 'public' | 'unlisted' | 'sealed'

export interface ShareAuditResult {
  ready: boolean
  eligible_count: number
  excluded_count: number
  total_bytes: number
  has_summary: boolean
  warnings: string[]
}

export async function auditShare(projectId: string, visibility: ShareExportVisibility) {
  return request<ShareAuditResult>('/api/v1/shares:audit', { method: 'POST', body: { source_kind: 'project', source_id: projectId, visibility } })
}

export interface ShareExportResult {
  series_id: string
  version: string
  sha256: string
  bytes: number
  visibility: ShareExportVisibility
  access_code?: string
}

export async function createShareSeries(projectId: string, title: string, visibility: ShareExportVisibility, locale = 'bilingual') {
  return request<{ id: string }>("/api/v1/shares", { method: 'POST', body: { source_kind: 'project', source_id: projectId, title, visibility, locale } })
}
export async function listShareSeries() {
  return request<{ items: Array<{ id: string; source_id: string; title: string; visibility: ShareExportVisibility; locale: string; latest_version: number; updated_at: string }> }>('/api/v1/shares')
}
export async function listShareVersions(seriesId: string) {
  return request<{ items: Array<{ version: number; exported_at: string; asset_count: number; bytes: number; content_sha256: string }> }>(`/api/v1/shares/${encodeURIComponent(seriesId)}/versions`)
}

export async function createShareCode(seriesId: string, label = 'Primary recipient') {
  return request<{ id: string; code: string; label: string }>(`/api/v1/shares/${encodeURIComponent(seriesId)}/codes`, { method: 'POST', body: { label } })
}
export async function listShareCodes(seriesId: string) {
  return request<{ items: Array<{ id: string; label: string; created_at: string; revoked_at?: string }> }>(`/api/v1/shares/${encodeURIComponent(seriesId)}/codes`)
}
export async function revokeShareCode(seriesId: string, codeId: string) {
  return request<void>(`/api/v1/shares/${encodeURIComponent(seriesId)}/codes/${encodeURIComponent(codeId)}/revoke`, { method: 'POST' })
}

export async function exportShare(
  project: Pick<CreatorProjectDTO, 'id' | 'slug'>,
  visibility: ShareExportVisibility,
  locale = 'bilingual',
  seriesId?: string,
): Promise<ShareExportResult> {
  const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'application/zip' })
  const token = getSessionToken()
  if (token) headers.set('X-Weft-Token', token)
  const res = await fetch('/api/v1/shares:export', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({ source_kind: 'project', source_id: project.id, series_id: seriesId, visibility, locale }),
  })
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || `Share export failed (HTTP ${res.status})`)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${project.slug || project.id}-share-v${res.headers.get('X-Weft-Share-Version') || '1'}.weftpack`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
  return {
    series_id: res.headers.get('X-Weft-Share-Series') || '',
    version: res.headers.get('X-Weft-Share-Version') || '',
    sha256: res.headers.get('X-Weft-Share-SHA256') || '',
    bytes: blob.size,
    visibility,
  }
}
