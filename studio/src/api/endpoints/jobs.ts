import { encodePathSegment, request } from '../client'
import type { CreateJobRequest, JobDTO } from '../types.gen'

const BASE = '/api/v1'

export function createJob(repoId: string, body: CreateJobRequest): Promise<JobDTO> {
  return request<JobDTO>(`${BASE}/repos/${encodePathSegment(repoId)}/jobs`, {
    method: 'POST',
    body,
  })
}

export function getJob(jobId: string, signal?: AbortSignal): Promise<JobDTO> {
  return request<JobDTO>(`${BASE}/jobs/${encodePathSegment(jobId)}`, { signal })
}

export function cancelJob(jobId: string): Promise<JobDTO | void> {
  return request<JobDTO | void>(`${BASE}/jobs/${encodePathSegment(jobId)}`, {
    method: 'DELETE',
  })
}
