import {
  WeftAPIError,
  encodePathSegment,
  getSessionToken,
  request,
  requestWithMeta,
} from '../client'
import type {
  CompileExportRequest,
  CompileExportResponse,
  CreateDramaProjectRequest,
  CreateDramaStageItemRequest,
  DramaProjectDTO,
  DramaStageItemDTO,
  ExportDramaPackRequest,
  ImportPackResponse,
  ListDramaProjectsResponse,
  SeedDemoDramaResponse,
  UpdateDramaProjectRequest,
  UpdateDramaStageItemRequest,
} from '../types.gen'

const BASE = '/api/v1'

export function listDramaProjects(signal?: AbortSignal): Promise<ListDramaProjectsResponse> {
  return request<ListDramaProjectsResponse>(`${BASE}/drama/projects`, { signal })
}

export async function getDramaProject(
  projectId: string,
  signal?: AbortSignal,
): Promise<DramaProjectDTO> {
  const { data, etag } = await requestWithMeta<DramaProjectDTO>(
    `${BASE}/drama/projects/${encodePathSegment(projectId)}`,
    { signal },
  )
  if (etag && !data.etag) {
    return { ...data, etag }
  }
  return data
}

export async function createDramaProject(
  body: CreateDramaProjectRequest,
): Promise<DramaProjectDTO> {
  const { data, etag } = await requestWithMeta<DramaProjectDTO>(`${BASE}/drama/projects`, {
    method: 'POST',
    body,
  })
  if (etag && !data.etag) {
    return { ...data, etag }
  }
  return data
}

export async function patchDramaProject(
  projectId: string,
  body: UpdateDramaProjectRequest,
  ifMatch: string,
): Promise<DramaProjectDTO> {
  const { data, etag } = await requestWithMeta<DramaProjectDTO>(
    `${BASE}/drama/projects/${encodePathSegment(projectId)}`,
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

export function deleteDramaProject(
  projectId: string,
  ifMatch: string,
): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(
    `${BASE}/drama/projects/${encodePathSegment(projectId)}`,
    {
      method: 'DELETE',
      ifMatch,
    },
  )
}

export function createDramaStageItem(
  projectId: string,
  body: CreateDramaStageItemRequest,
): Promise<DramaStageItemDTO> {
  return request<DramaStageItemDTO>(
    `${BASE}/drama/projects/${encodePathSegment(projectId)}/items`,
    {
      method: 'POST',
      body,
    },
  )
}

export function patchDramaStageItem(
  projectId: string,
  itemId: string,
  body: UpdateDramaStageItemRequest,
): Promise<DramaStageItemDTO> {
  return request<DramaStageItemDTO>(
    `${BASE}/drama/projects/${encodePathSegment(projectId)}/items/${encodePathSegment(itemId)}`,
    {
      method: 'PATCH',
      body,
    },
  )
}

export function deleteDramaStageItem(
  projectId: string,
  itemId: string,
): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(
    `${BASE}/drama/projects/${encodePathSegment(projectId)}/items/${encodePathSegment(itemId)}`,
    {
      method: 'DELETE',
    },
  )
}

export function seedDemoDramaProject(): Promise<SeedDemoDramaResponse> {
  return request<SeedDemoDramaResponse>(`${BASE}/drama/projects:seed-demo`, {
    method: 'POST',
    body: {},
  })
}

export function compileDramaExport(
  projectId: string,
  body: CompileExportRequest,
  signal?: AbortSignal,
): Promise<CompileExportResponse> {
  return request<CompileExportResponse>(
    `${BASE}/drama/projects/${encodePathSegment(projectId)}:compile-export`,
    {
      method: 'POST',
      body,
      signal,
    },
  )
}

function parseFilenameFromDisposition(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1])
    } catch {
      return utf8Match[1]
    }
  }
  const plainMatch = disposition.match(/filename="?([^";]+)"?/i)
  return plainMatch?.[1] || fallback
}

export interface ExportPackBlobResult {
  blob: Blob
  filename: string
}

export async function exportDramaPackBlob(
  projectId: string,
  body: ExportDramaPackRequest = {},
  signal?: AbortSignal,
): Promise<ExportPackBlobResult> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'application/zip, application/octet-stream, application/json',
  })
  const tok = getSessionToken()
  if (tok) headers.set('X-Weft-Token', tok)

  const res = await fetch(
    `${BASE}/drama/projects/${encodePathSegment(projectId)}:export-pack`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(body),
      signal,
    },
  )

  if (!res.ok) {
    let message = `Export failed with HTTP ${res.status}`
    let code = `HTTP_${res.status}`
    try {
      const errJson = (await res.json()) as { error?: { code?: string; message?: string } }
      if (errJson.error?.message) message = errJson.error.message
      if (errJson.error?.code) code = errJson.error.code
    } catch {
      // Ignore parse failure on binary error body.
    }
    throw new WeftAPIError(res.status, { code, message, retryable: false })
  }

  const blob = await res.blob()
  const filename = parseFilenameFromDisposition(
    res.headers.get('Content-Disposition'),
    `${projectId}.weftpack`,
  )
  return { blob, filename }
}

export function importPackFile(
  file: File | Blob,
  dryRun = false,
  signal?: AbortSignal,
): Promise<ImportPackResponse> {
  const form = new FormData()
  form.append('dry_run', dryRun ? 'true' : 'false')
  const safeName = file instanceof File && file.name ? file.name : 'bundle.weftpack'
  form.append('file', file, safeName)

  return request<ImportPackResponse>(`${BASE}/packs:import`, {
    method: 'POST',
    body: form,
    signal,
  })
}
