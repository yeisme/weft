import { encodePathSegment, encodeRelPath, request, requestWithMeta } from '../client'
import type {
  ApplyCommandsRequest,
  ApplyCommandsResponse,
  ApplyTemplateTranslationRequest,
  ApplyTemplateTranslationResponse,
  CreateSolutionRequest,
  CreateSolutionResponse,
  FileContentDTO,
  ListSolutionsResponse,
  PreviewRequest,
  PreviewResponse,
  PutFileRequest,
  PutFileResponse,
  SolutionDetailDTO,
  TemplateTranslateRequest,
  TemplateTranslateResponse,
} from '../types.gen'

const BASE = '/api/v1'

export interface ListSolutionsParams {
  q?: string
  category?: string
  tag?: string
  maturity?: string
  consumer?: string
  modality?: string
  cursor?: string
}

export function listSolutions(
  repoId: string,
  params?: ListSolutionsParams,
  signal?: AbortSignal,
): Promise<ListSolutionsResponse> {
  const sp = new URLSearchParams()
  if (params?.q) sp.set('q', params.q)
  if (params?.category) sp.set('category', params.category)
  if (params?.tag) sp.set('tag', params.tag)
  if (params?.maturity) sp.set('maturity', params.maturity)
  if (params?.consumer) sp.set('consumer', params.consumer)
  if (params?.modality) sp.set('modality', params.modality)
  if (params?.cursor) sp.set('cursor', params.cursor)
  const qs = sp.toString()
  return request<ListSolutionsResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions${qs ? `?${qs}` : ''}`,
    { signal },
  )
}

export async function getSolution(
  repoId: string,
  pkg: string,
  id: string,
  signal?: AbortSignal,
): Promise<SolutionDetailDTO> {
  const { data, etag } = await requestWithMeta<SolutionDetailDTO>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions/${encodePathSegment(pkg)}/${encodePathSegment(id)}`,
    { signal },
  )
  if (etag && (!data.revision || !data.revision.etag)) {
    return {
      ...data,
      revision: {
        value: data.revision?.value || etag.replace(/^"|"$/g, ''),
        merkle: data.revision?.merkle,
        etag,
      },
    }
  }
  return data
}

export function createSolution(
  repoId: string,
  body: CreateSolutionRequest,
  idempotencyKey?: string,
): Promise<CreateSolutionResponse> {
  return request<CreateSolutionResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions`,
    {
      method: 'POST',
      body,
      idempotencyKey,
    },
  )
}

export function deleteSolution(
  repoId: string,
  pkg: string,
  id: string,
  ifMatch: string,
): Promise<{ deleted?: string } | void> {
  return request<{ deleted?: string } | void>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions/${encodePathSegment(pkg)}/${encodePathSegment(id)}`,
    {
      method: 'DELETE',
      ifMatch,
    },
  )
}

function isHumanMarkdownRelPath(relPath: string): boolean {
  return /^(prompts|docs)\/[^/]+\.md$/.test(relPath)
}

export async function readFile(
  repoId: string,
  pkg: string,
  id: string,
  relPath: string,
  signal?: AbortSignal,
): Promise<FileContentDTO> {
  const { data, etag } = await requestWithMeta<FileContentDTO | string>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions/${encodePathSegment(pkg)}/${encodePathSegment(id)}/files/${encodeRelPath(relPath)}`,
    { signal },
  )
  if (typeof data === 'string') {
    const cleanEtag = etag ?? ''
    const sha = cleanEtag.replace(/^"sha256:|"$/g, '')
    return {
      rel_path: relPath,
      content: data,
      sha256: sha,
      etag: cleanEtag,
      read_only: !isHumanMarkdownRelPath(relPath),
    }
  }
  return {
    ...data,
    rel_path: data.rel_path || relPath,
    etag: data.etag || etag || '',
  }
}

export async function writeFile(
  repoId: string,
  pkg: string,
  id: string,
  relPath: string,
  content: string,
  ifMatch: string,
): Promise<PutFileResponse> {
  const payload: PutFileRequest = { content }
  const { data, etag } = await requestWithMeta<PutFileResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions/${encodePathSegment(pkg)}/${encodePathSegment(id)}/files/${encodeRelPath(relPath)}`,
    {
      method: 'PUT',
      body: payload,
      ifMatch,
    },
  )
  if (data.file && !data.file.etag && etag) {
    return { ...data, file: { ...data.file, etag } }
  }
  return data
}

export function applyCommands(
  repoId: string,
  pkg: string,
  id: string,
  body: ApplyCommandsRequest,
  ifMatch?: string,
): Promise<ApplyCommandsResponse> {
  return request<ApplyCommandsResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions/${encodePathSegment(pkg)}/${encodePathSegment(id)}:apply`,
    {
      method: 'POST',
      body,
      ifMatch: body.dry_run ? undefined : ifMatch,
    },
  )
}

export function previewRender(
  repoId: string,
  body: PreviewRequest,
  signal?: AbortSignal,
): Promise<PreviewResponse> {
  return request<PreviewResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/preview`,
    {
      method: 'POST',
      body,
      signal,
    },
  )
}

export function translateSolution(
  repoId: string,
  pkg: string,
  id: string,
  body: TemplateTranslateRequest,
  signal?: AbortSignal,
): Promise<TemplateTranslateResponse> {
  return request<TemplateTranslateResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions/${encodePathSegment(pkg)}/${encodePathSegment(id)}:translate`,
    {
      method: 'POST',
      body,
      signal,
    },
  )
}

export function applySolutionTranslation(
  repoId: string,
  pkg: string,
  id: string,
  body: ApplyTemplateTranslationRequest,
): Promise<ApplyTemplateTranslationResponse> {
  return request<ApplyTemplateTranslationResponse>(
    `${BASE}/repos/${encodePathSegment(repoId)}/solutions/${encodePathSegment(pkg)}/${encodePathSegment(id)}:apply-translation`,
    {
      method: 'POST',
      body,
    },
  )
}

export function formatPromptRepoRef(params: {
  repo: string
  pkg: string
  id: string
  version?: string
  role?: string
  locale?: string
}): string {
  const base = params.version
    ? `promptrepo://${params.repo}/${params.pkg}/${params.id}@${params.version}`
    : `promptrepo://${params.repo}/${params.pkg}/${params.id}`
  const sp = new URLSearchParams()
  if (params.role) sp.set('role', params.role)
  if (params.locale) sp.set('locale', params.locale)
  const qs = sp.toString()
  return qs ? `${base}?${qs}` : base
}
