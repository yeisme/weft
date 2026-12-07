import { request } from '../client'
import type {
  CaptureSnippetRequest,
  CaptureSnippetResponse,
  CaptureThoughtRequest,
  CaptureThoughtResponse,
  CaptureUrlRequest,
  CaptureUrlResponse,
} from '../types.gen'

const BASE = '/api/v1/capture'

export function captureSnippet(body: CaptureSnippetRequest): Promise<CaptureSnippetResponse> {
  return request<CaptureSnippetResponse>(`${BASE}/snippet`, {
    method: 'POST',
    body,
  })
}

export function captureUrl(body: CaptureUrlRequest): Promise<CaptureUrlResponse> {
  return request<CaptureUrlResponse>(`${BASE}/url`, {
    method: 'POST',
    body,
  })
}

export function captureThought(body: CaptureThoughtRequest): Promise<CaptureThoughtResponse> {
  return request<CaptureThoughtResponse>(`${BASE}/thought`, {
    method: 'POST',
    body,
  })
}
