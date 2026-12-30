import { encodePathSegment, getSessionToken, request, requestWithMeta } from '../client'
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

export type ShowcaseLocale = 'zh-CN' | 'en' | 'bilingual'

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

export function updateProject(id: string, body: UpdateProjectRequest, revision?: number): Promise<CreatorProjectDTO> {
  return request<CreatorProjectDTO>(`${BASE}/${encodePathSegment(id)}`, {
    method: 'PATCH',
    ifMatch: revision ? String(revision) : undefined,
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

export function getProjectShowcaseUrl(
  projectId: string,
  opts?: boolean | { download?: boolean; locale?: ShowcaseLocale },
): string {
  const download = typeof opts === 'boolean' ? opts : Boolean(opts?.download)
  const locale = typeof opts === 'object' ? opts?.locale : undefined
  const sp = new URLSearchParams()
  if (locale) sp.set('locale', locale)
  if (download) sp.set('download', '1')
  const qs = sp.toString()
  return `${BASE}/${encodePathSegment(projectId)}/showcase.html${qs ? `?${qs}` : ''}`
}

function documentPagePath(projectId: string, locale: string, part?: 'text'): string {
  const query = new URLSearchParams({ locale, ...(part && { part }) })
  return `${BASE}/${encodePathSegment(projectId)}/page.html?${query}`
}

function omittedCount(headers: Headers): number | null {
  const raw = headers.get('X-Weft-Withheld')
  if (!raw || !/^\d+$/.test(raw)) return null
  const value = Number(raw)
  return Number.isSafeInteger(value) ? value : null
}

export async function previewDocumentOmissions(projectId: string, locale: string, signal: AbortSignal): Promise<number | null> {
  const { headers } = await requestWithMeta<void>(documentPagePath(projectId, locale), {
    method: 'HEAD', signal, headers: { Accept: 'text/html' },
  })
  return /^text\/html(?:;|$)/i.test(headers.get('Content-Type') || '') ? omittedCount(headers) : null
}

/** A document as one file that opens in any browser, or its text alone to be put into another document. `withheld` private assets are not in it. */
export async function getDocumentPage(projectId: string, locale: string, part?: 'text'): Promise<{ html: string; withheld: number | null }> {
  const { data, headers } = await requestWithMeta<string | undefined>(documentPagePath(projectId, locale, part), { headers: { Accept: 'text/html' } })
  if (!/^text\/html(?:;|$)/i.test(headers.get('Content-Type') || '') || typeof data !== 'string' || !data.trim()) {
    throw new Error('Invalid document page')
  }
  return { html: data, withheld: omittedCount(headers) }
}

export async function fetchProjectShowcaseHtml(
  projectId: string,
  opts?: AbortSignal | { locale?: ShowcaseLocale; signal?: AbortSignal },
): Promise<string> {
  const isSignal = Boolean(opts && typeof opts === 'object' && 'aborted' in opts)
  const signal = isSignal ? (opts as AbortSignal) : (opts as { signal?: AbortSignal } | undefined)?.signal
  const locale = isSignal
    ? undefined
    : (opts as { locale?: ShowcaseLocale } | undefined)?.locale
  const headers = new Headers({ Accept: 'text/html, */*' })
  const token = getSessionToken()
  if (token) headers.set('X-Weft-Token', token)
  const res = await fetch(getProjectShowcaseUrl(projectId, { locale }), {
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
  locale?: ShowcaseLocale,
): Promise<void> {
  const headers = new Headers({ Accept: 'text/html, */*' })
  const token = getSessionToken()
  if (token) headers.set('X-Weft-Token', token)
  const res = await fetch(getProjectShowcaseUrl(projectId, { download: true, locale }), {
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
  const suffix = locale ? `-${locale.toLowerCase()}` : ''
  a.download = `${slug || projectId}-storefront${suffix}.html`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
