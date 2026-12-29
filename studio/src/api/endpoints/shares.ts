import { encodePathSegment, request } from '../client'

export interface ProjectShareDTO {
  id: string
  project_id: string
  token: string
  share_url: string
  title_override?: string
  locale: 'auto' | 'zh-CN' | 'en' | 'bilingual' | string
  show_toc: boolean
  allow_download: boolean
  has_passcode: boolean
  expires_at?: string
  revoked_at?: string
  view_count: number
  created_at: string
  updated_at: string
}

export interface CreateProjectShareInput {
  title_override?: string
  locale?: string
  show_toc?: boolean
  allow_download?: boolean
  expires_in_hours?: number
  passcode?: string
}

export interface PatchProjectShareInput {
  title_override?: string
  locale?: string
  show_toc?: boolean
  allow_download?: boolean
  expires_in_hours?: number
  passcode?: string
  revoked?: boolean
}

export interface PublicShareAssetDTO {
  asset_id: string
  title: string
  summary?: string
  media_kind: string
  role?: string
  content_url: string
  thumb_url?: string
  preview_url?: string
}

export interface PublicShareTranslationDTO {
  locale: string
  title: string
  summary: string
  markdown_doc: string
}

export interface PublicShareViewResponse {
  share: ProjectShareDTO
  project_id: string
  slug: string
  title: string
  summary: string
  stage: string
  markdown_doc: string
  cover_url?: string
  tags: string[]
  assets: PublicShareAssetDTO[]
  translations?: PublicShareTranslationDTO[]
  passcode_required?: boolean
}

/** The links to a document. `base_url` is where they lead, also while there is none yet. */
export function listProjectShares(projectId: string, signal?: AbortSignal) {
  return request<{ items: ProjectShareDTO[]; base_url?: string }>(
    `/api/v1/projects/${encodePathSegment(projectId)}/shares`,
    { signal },
  )
}

export function createProjectShare(projectId: string, body: CreateProjectShareInput) {
  return request<ProjectShareDTO>(
    `/api/v1/projects/${encodePathSegment(projectId)}/shares`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

export function patchProjectShare(projectId: string, shareId: string, body: PatchProjectShareInput) {
  return request<ProjectShareDTO>(
    `/api/v1/projects/${encodePathSegment(projectId)}/shares/${encodePathSegment(shareId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  )
}

export function deleteProjectShare(projectId: string, shareId: string) {
  return request<void>(
    `/api/v1/projects/${encodePathSegment(projectId)}/shares/${encodePathSegment(shareId)}`,
    { method: 'DELETE' },
  )
}

export async function fetchPublicShare(
  token: string,
  passcode?: string,
  signal?: AbortSignal,
): Promise<{ status: number; data?: PublicShareViewResponse; errorMessage?: string }> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (passcode?.trim()) {
    headers['X-Weft-Share-Passcode'] = passcode.trim()
  }
  const res = await fetch(`/api/v1/public/shares/${encodePathSegment(token)}`, {
    method: 'GET',
    headers,
    signal,
  })
  const text = await res.text()
  let parsed: PublicShareViewResponse | { message?: string; error?: { message?: string } } | undefined
  try {
    parsed = text ? (JSON.parse(text) as PublicShareViewResponse) : undefined
  } catch {
    parsed = undefined
  }
  if (res.status === 200 || res.status === 401) {
    return { status: res.status, data: parsed as PublicShareViewResponse }
  }
  const errObj = parsed as { message?: string; error?: { message?: string } } | undefined
  return {
    status: res.status,
    errorMessage: errObj?.error?.message ?? errObj?.message ?? res.statusText,
  }
}
